// BTC Ledger bot: 48-step Donchian breakout on ETH/SOL/RAY quoted in BTC.
//
// Idea in one line: stay in BTC (score 1.0, zero drawdown) until an asset prints a
// confirmed 48-step high, then ride it with a third of total holdings; leave the
// whole position when it prints a confirmed 48-step low. Breakouts need a 0.5%
// margin over the old high so flat-range noise does not trigger a trade, and
// breakdowns need only a 0.3% margin under the old low, so exits fire sooner than
// entries and a falling asset is dropped before it drags the equity curve down.
// The 0.3% fee is only ever paid on a move that has already proved itself.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON candle per line on stdin, one
// JSON decision per line on stdout, nothing else on either stream:
//   in:  {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//   out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
// Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit. Open and
// close are the only fill/mark prices; high/low are information only; volume is "0".
// One line per asset per 15-minute step, in the order ETH, SOL, RAY.
//
// What the bot keeps of the rules, exactly as the replay computes them:
//   - An order decided on an asset's line fills at the open of that asset's next
//     candle (t + 15 min). When the asset's next line closes later than that, the
//     order was rejected (no candle) and nothing changed. An order on the last
//     step never fills.
//   - Total holdings E is the BTC balance plus every position valued at its latest
//     close. A buy of N spends floor(E x N / 100), rejected when the spend is more
//     than the BTC balance less the spend of other buys still waiting to fill.
//   - A buy fills as floor(floor(spend x 9970 / 10000) x 10^12 / open) units; a
//     sell fills at the next open with the same 0.3% fee taken from the proceeds.
//   - All arithmetic is exact BigInt: the price strings are exact, no float ever
//     touches a price, a balance, or a quantity.
//   - The bot is a pure function of the closes it has seen: no clock, no random
//     seed, no network, so its two replay runs always agree.
//
// Run: node main.ts   (Node 22 runs this TypeScript as it is; no dependencies.)

const STEP_MS = 15 * 60_000;
const SCALE = 10n ** 12n; // pBTC per BTC, and 10^-12 units per whole unit
const FEE_NUM = 9970n; // 0.3% fee: keep 9970 of every 10000
const FEE_DEN = 10_000n;
const LOOKBACK = 48; // steps (12 hours) for the Donchian channel
const MARGIN_NUM = 1005n; // breakout needs close 0.5% above the old high
const EXIT_NUM = 997n; // breakdown needs close 0.3% below the old low: exit sooner than entry
const MARGIN_DEN = 1000n;
const BUY_PCT = 33; // percent of total holdings per entry
const SELL_PCT = 100; // a sell always closes the whole position
const HOLD = { action: 'hold' } as const;

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof ASSETS)[number];

type Pending =
  | { side: 'buy'; t: number; spend: bigint }
  | { side: 'sell'; t: number; qty: bigint }
  | null;

/** What the bot knows about one asset: its closes, its position, its open order. */
interface Book {
  closes: bigint[]; // closes seen, oldest first, capped at LOOKBACK + 1
  pos: bigint; // units held, in 10^-12 units
  latestClose: bigint | null;
  pending: Pending;
}

const books = new Map<Asset, Book>();
for (const a of ASSETS) books.set(a, { closes: [], pos: 0n, latestClose: null, pending: null });

let btc = SCALE; // BTC balance in pBTC; starts at 1.0 BTC

/** value(q, p) = floor(q x p / 10^12), the BTC value of q units at price p. */
function value(q: bigint, p: bigint): bigint {
  return (q * p) / SCALE;
}

/** BTC still free to spend: balance less the spend of buys still waiting to fill. */
function freeBtc(): bigint {
  let reserved = 0n;
  for (const b of books.values()) {
    if (b.pending !== null && b.pending.side === 'buy') reserved += b.pending.spend;
  }
  return btc - reserved;
}

/** Total holdings E: BTC balance plus every position at its latest close. */
function totalHoldings(): bigint {
  let e = btc;
  for (const b of books.values()) {
    if (b.pos > 0n && b.latestClose !== null) e += value(b.pos, b.latestClose);
  }
  return e;
}

/**
 * Settle the asset's pending order against this line. The order filled at this
 * candle's open only when this is the very next step; any later line means the
 * asset had no candle at the next step and the order was rejected.
 */
function settle(book: Book, t: number, open: bigint): void {
  const p = book.pending;
  book.pending = null;
  if (p === null || t !== p.t + STEP_MS) return;
  if (p.side === 'buy') {
    const qty = ((p.spend * FEE_NUM) / FEE_DEN) * SCALE / open;
    if (qty > 0n) {
      btc -= p.spend;
      book.pos += qty;
    }
  } else {
    const proceeds = (value(p.qty, open) * FEE_NUM) / FEE_DEN;
    book.pos -= p.qty;
    btc += proceeds;
  }
}

/**
 * The decision for one candle line. The pending order is settled first, then the
 * close joins the history, then the channel is read off the 48 closes before it:
 *   - buy 33% of total holdings when the close breaks 0.5% above the highest of
 *     the prior 48 closes and nothing is held;
 *   - sell 100% when the close breaks 0.5% below the lowest of the prior 48
 *     closes and a position is held;
 *   - hold otherwise, including the whole 48-step warm-up, where no channel
 *     exists yet and the bot cannot know whether a move is a breakout.
 * A buy that would spend more BTC than is free is shrunk to what is free, and
 * skipped entirely when that would be under the 20% minimum size.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !ASSETS.includes(asset as Asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const book = books.get(asset as Asset)!;
  const o = BigInt(open);
  const k = BigInt(close);
  if (o <= 0n || k <= 0n) return HOLD;

  settle(book, t as number, o);
  book.latestClose = k;

  const prior = book.closes;
  book.closes = [...prior.slice(-LOOKBACK), k];
  if (prior.length < LOOKBACK) return HOLD;

  let hi = prior[0];
  let lo = prior[0];
  for (const x of prior) {
    if (x > hi) hi = x;
    if (x < lo) lo = x;
  }

  const e = totalHoldings();
  if (book.pos === 0n && k * MARGIN_DEN > hi * MARGIN_NUM) {
    // Breakout entry: spend a third of total holdings, capped at the free BTC.
    let spend = (e * BigInt(BUY_PCT)) / 100n;
    const free = freeBtc();
    if (spend > free) spend = free;
    const pct = Number((spend * 100n) / e);
    if (pct < 20 || spend <= 0n) return HOLD;
    book.pending = { side: 'buy', t: t as number, spend };
    return { action: 'buy', pct };
  }
  if (book.pos > 0n && k * MARGIN_DEN < lo * EXIT_NUM) {
    // Breakdown exit: sell the whole position (pct 100 sells at least it).
    const qty = (e * SCALE) / k;
    book.pending = { side: 'sell', t: t as number, qty: qty >= book.pos ? book.pos : qty };
    return { action: 'sell', pct: SELL_PCT };
  }
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8; a last line with
 * no newline is yielded too. Each line is answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
