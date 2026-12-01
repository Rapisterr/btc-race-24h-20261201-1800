# BTC Race Bot — slow EMA crossover

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Rapisterr/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Rapisterr/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A bot that trades Coinbase Wrapped BTC (cbBTC) against USDC minute by minute
for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800).
It starts with 1,000 USDC of paper money; nothing is traded for real.

## Strategy

Slow EMA crossover, long only, full size. One-minute cbBTC bars are mostly
noise (about 7 bps of 1-minute return standard deviation) against a ~26 bps
round-trip cost, so fast signals whipsaw and bleed fees — a plain EMA(8) /
EMA(21) cross loses over $100 on the published dev window in 72 trades.
This bot trades a handful of times and rides a sustained move:

- **Enter:** EMA(70) crosses above EMA(180), full cash.
- **Exit:** EMA(70) crosses back below EMA(180), whole position.
- No take-profit, no trailing stop: on the dev window both cut winning
  rides short. Each order caps slippage at 100 bps past the close it was
  decided on.

Backtested on the published 24h dev window (which rose +2.87%): **+$19.79
net PnL, 4 trades, 2.1% max drawdown**. On the same window run backwards
as a falling-market stress test it loses only $2.13, where buy-and-hold
loses $32.15. Neighbouring spans (60–75 / 170–180) land within a dollar or
two of the same result, so the parameters sit on a plateau, not a tuned peak.

## Run

`main.ts` speaks `agent-fun/bars-replay/v1` (newline-delimited JSON on
stdin/stdout) through the kit's `vendor/makefun-bars.ts` shim, copied
byte-identical from the kit SDK. Node 22, standard library only, fully
deterministic: two runs on the same bars produce the same orders byte
for byte.

## License

MIT — see [LICENSE](LICENSE).
