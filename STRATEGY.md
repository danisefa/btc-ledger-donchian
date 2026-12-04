# STRATEGY.md — BTC Ledger: Donchian breakout bot

## What the bot does

The bot trades ETH, SOL and RAY against BTC on 15-minute candles, starting from
1.0 BTC. It is a **48-step (12-hour) Donchian breakout bot with a 0.5% confirmation
margin**:

- **Entry.** When an asset's close breaks **0.5% above the highest close of the
  prior 48 candles** and the bot holds none of it, it buys **33% of total
  holdings** (E = BTC balance + positions at latest close). One third per asset
  means a fully confirmed market puts ~99% of holdings to work.
- **Exit.** When an asset's close breaks **0.3% below the lowest close of the
  prior 48 candles** while a position is held, it sells **100%** — the whole
  position, in one order. The exit margin is deliberately tighter than the
  entry margin (0.3% vs 0.5%): exits fire sooner than entries, so a falling
  asset is dropped before it drags the equity curve — and the score — down.
- **Otherwise it holds.** In particular it holds through the first 48 candles of
  each asset, where no channel exists yet, and it holds in BTC whenever no asset
  is breaking out.

## Why this shape

The practice window (1–4 Dec 2026) is the evidence. Alt/BTC ratios were flat
and noisy for two days, then rallied 4–6% per asset in the last day:

- Buy-and-hold scores 1.054 BTC on practice — but only 0.82 on the same window
  reversed (a falling market), because it rides every drawdown to the bottom.
- One-candle momentum (the kit's baseline shape) scores 0.62: 440 trades, fees
  eat it alive. Fast EMA crossovers score 0.98–0.99 for the same reason.
- This bot scores **1.0375** on practice in an offline replay of the exact
  rules, **0.984** on the reversed window, and **1.001** on a rally-then-crash
  window built from the same data. It gives up ~2 points of upside in a rising
  market to keep ~16 points in a falling one.

The 0.5% margin is what keeps it out of flat-range noise: without it the same
channel trades 13 times on practice; with it, 5. The 48-step channel is long
enough that a breakout means a real regime move, short enough to catch a rally
that starts mid-window.

## Risk controls

- **Fee discipline.** At most a handful of trades per window (5 on practice), so
  the 0.3% fee per trade is noise, not the strategy.
- **Position sizing.** 33% of total holdings per asset, never more; a buy is
  shrunk to the free BTC when other buys are still waiting to fill, and skipped
  when that would fall under the 20% minimum size — so an order is never
  rejected for insufficient balance.
- **Drawdown guard by construction.** The score is final BTC × (1 − worst
  drawdown). Exiting on a 48-step breakdown caps how far a falling asset can
  drag the equity curve; staying in BTC scores exactly 1.0 with zero drawdown
  when nothing is breaking out.
- **Determinism.** The bot is a pure function of the closes it has seen: no
  clock, no randomness, no network. Its two replay runs always agree.

## Bookkeeping (exact integer math, as the replay computes it)

- All prices, balances and quantities are `BigInt`; the price strings are exact
  and no float ever touches them.
- An order decided on a line fills at the open of that asset's next candle
  (t + 15 min). The bot settles each pending order when the asset's next line
  arrives, using that line's open as the fill price; a line arriving later than
  t + 15 min means the order was rejected (no candle) and nothing changed.
- `E = BTC balance + Σ value(position, latest close)`; a buy spends
  `floor(E × 33 / 100)`, fills as
  `floor(floor(spend × 9970 / 10000) × 10^12 / open)` units; a sell's proceeds
  are `floor(value(qty, open) × 9970 / 10000)`.
- A malformed or unreadable line is answered `hold`, so the bot never breaks
  lockstep with the replay.

## What it does not do

- No leverage, no shorting, no look-ahead: every decision uses only closes
  already received. High/low are read but never used for decisions (they are
  information only in the rules). Volume is always "0" and is ignored.
- No model calls, no secrets, no files outside this repository.
