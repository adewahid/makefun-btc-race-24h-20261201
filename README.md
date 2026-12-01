# Dip-Ladder Trend Rider — cbBTC 24h Race

[![make.fun](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/adewahid/makefun-btc-race-24h-20261201/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/adewahid/makefun-btc-race-24h-20261201/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

Entry for [Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261201-1800) — a bot that trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain prices, starting with $1,000 of paper money. Simulation only; no real money is traded.

Referral code: `zsgcm8j7`

## Strategy

BTC trends more often than it snaps, and every round trip costs ~26 bps in fees, slippage and price impact — so this bot trades rarely, and only for moves bigger than its costs.

- **Immediate opening tranche.** On the first tradable batch it buys 50% of equity at once. The position is live from the start; it never sits in cash for hours waiting for a signal.
- **Dip ladder.** While invested it adds $200 tranches when the price dips 0.6% / 1.2% / 2.0% below the trailing 240-bar high, each level once per high regime, scaling in cheaper instead of chasing.
- **Trend exit.** It sells everything when the price falls 2.5% below the trailing 240-bar high, or when the close sits 1.0% or more below the 12-hour EMA for 30 straight minutes (only after 240 bars of history, so the slow EMA is never trusted while it is still warming up). A falling race window is ridden to the exit, not to the bottom.
- **Re-entry.** After an exit it buys back with all its cash only when the price makes a new high above the high it fell from. No buying back into a falling market, no whipsaw on every EMA wiggle.
- **No per-trade take-profit or stop.** On the dev window those churned the bot to death in a grinding uptrend; the only exits are the two trend exits above.

## Dev-window result (grade-local, --driver process)

Dev window: 2026-11-30 18:00 UTC → 2026-12-01 18:00 UTC (1,440 bars, first close $58,777.82 → last close $60,463.23, +2.87%).

- Net PnL **+$28.01** on the $1,000 start (buy-and-hold on the same window: +$25.26)
- 3 trades, first position on batch 0 (minute 0 of the tradable window)
- Max drawdown 1.75%, guardrails met

Held-out halves (same strategy, each half re-run from $1,000): first 12h +$26.96 (3 trades), last 12h −$3.74 (3 trades) — the strategy does not depend on the early rally alone, and it loses little in the flat second half where buy-and-hold loses $2.27.

Stress checks (synthetic windows): steady −3.5% decline −$8.87 (buy-and-hold −$38.94), sharp −6% crash −$21.50 (buy-and-hold −$63.51), steady +3.6% rise +$17.00, flat chop −$5.72.

## How to run

Node 22, no dependencies, no network:

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` (NDJSON on stdin/stdout) via the vendored shim in `vendor/makefun-bars.ts` (a byte-for-byte copy of the kit SDK). It is fully deterministic: no clock, no randomness, no environment, no files outside the repo.

## Files

- `main.ts` — the bot
- `vendor/makefun-bars.ts` — the kit's bars-replay shim, byte-for-byte
- `LICENSE` — MIT

## License

MIT — see [LICENSE](LICENSE).
