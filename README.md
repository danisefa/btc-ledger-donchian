# btc-ledger-donchian

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/danisefa/btc-ledger-donchian/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/danisefa/btc-ledger-donchian/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A 48-step Donchian breakout bot for make.fun's "BTC Ledger: Trade 14 Assets, Keep the Most BTC" bounty. It stays in BTC until an asset's close breaks 0.5% above its prior 48 closes, buys a third of total holdings, and exits the whole position when the close breaks 0.5% below the prior 48 closes. See STRATEGY.md for the full reasoning and the offline backtest numbers.

## Run it

```sh
node main.ts
```

It reads one JSON candle per line on stdin and answers one JSON decision per line on stdout. Node 22 or later, no dependencies.

---

<sub>Entered on [make.fun](https://make.fun/?ref=d1pmpsvj&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
