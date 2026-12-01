// Dip-ladder trend rider for the cbBTC 24h race (btc-race-24h-20261201-1800).
//
// Idea: BTC trends more often than it snaps, and every round trip costs ~26 bps,
// so this bot trades rarely and only for moves bigger than its costs.
//
//   - Opening tranche: on the FIRST tradable batch (the first batch after any
//     warm-up) it buys 50% of equity at once. The user asked for a position
//     live from the start, not hours of waiting in cash for a signal.
//   - Dip ladder: while invested it adds $200 tranches when the price dips
//     0.6% / 1.2% / 2.0% below the trailing 240-bar high, each level once per
//     high regime, so it scales in cheaper instead of chasing.
//   - Trend exit: it sells EVERYTHING when the price falls 2.5% below the
//     trailing 240-bar high, or when the close sits 1.0% or more below the
//     12-hour EMA for 30 straight minutes (only once 240 bars of history
//     exist, so the slow EMA is not trusted while it is still warming up).
//     A falling race window is ridden to the exit, not to the bottom.
//   - Re-entry: after an exit it buys back with all its cash only when the
//     price makes a new high above the high it fell from. No buying back
//     into a falling market, no whipsaw on every EMA wiggle.
//   - No per-trade take-profit or stop: on the dev window those churned the
//     bot to death in a grinding uptrend. The only exits are the two trend
//     exits above.
//
// Deterministic: no clock, no randomness, no environment, no files. Every
// decision comes from the hello and the batches the harness sends, so two
// executions on the same data produce byte-identical action logs.

import { runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 300;

// Amounts in micro-USDC (1 USDC = 1,000,000 quote units).
const TRANCHE_USDC = 200_000_000n; // $200 dip-ladder tranche
const MIN_NOTIONAL = 1_000_000n; // $1, the protocol minimum for a buy

// Strategy constants, in basis points unless noted.
const OPEN_BPS = 5_000; // opening tranche: 50% of equity
const LADDER_LEVELS_BPS = [60, 120, 200]; // dip below the trailing high
const TRAIL_EXIT_BPS = 250; // sell all on a 2.5% fall from the trailing high
const EMA_BARS = 720; // 12-hour EMA of 1-minute closes
const EMA_EXIT_BPS = 100; // 1.0% below the EMA
const EMA_EXIT_PERSIST = 30; // ... for 30 straight minutes
const EMA_WARMUP_BARS = 240; // do not trust the EMA before this many bars
const HIGH_WINDOW = 240; // trailing-high lookback, in bars
const HIGH_RESET_BPS = 100; // re-arm the ladder after a 1% higher high

let opened = false;
let closes: number[] = []; // last HIGH_WINDOW closes, in USDC
let ema = 0; // 12-hour EMA of closes, in USDC
let barsSeen = 0;
let armedHigh = 0; // trailing high the ladder levels were armed at
const usedLevels = new Set<number>();
let exitHigh: number | null = null; // trailing high at the last full exit
let belowCount = 0; // consecutive minutes >= 1% below the EMA

function trailingHigh(): number {
  let high = 0;
  for (const c of closes) if (c > high) high = c;
  return high;
}

await runBars({
  onBatch(state): OrderInput[] {
    // Orders decided on a warm-up batch are rejected, so wait for the
    // first tradable batch. The opening tranche goes on that batch.
    if (state.warmingUp) return [];
    const closeRaw = state.close(SYMBOL);
    if (closeRaw === null) return [];
    const price = Number(closeRaw) / 100_000; // price_scale 5

    // Track the bar: EMA first, then the trailing-high window.
    if (barsSeen === 0) ema = price;
    else ema += (price - ema) / EMA_BARS;
    closes.push(price);
    if (closes.length > HIGH_WINDOW) closes.shift();
    barsSeen += 1;
    const high = trailingHigh();
    if (armedHigh === 0 || high > armedHigh * (1 + HIGH_RESET_BPS / 10_000)) {
      armedHigh = high;
      usedLevels.clear();
    }

    const position = state.positions.get(SYMBOL);
    const heldQty = position === undefined ? 0n : position.qty;
    const room = state.weightRoom(SYMBOL); // headroom to 100% of equity

    // The opening tranche: half the equity, on the first tradable batch.
    if (!opened) {
      opened = true;
      const spend = state.cash / (10_000n / BigInt(OPEN_BPS));
      const amount = spend < room ? spend : room;
      if (amount < MIN_NOTIONAL) return [];
      const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }

    // Trend exits: trailing-stop fall, or a persistent break below the EMA.
    if (heldQty > 0n) {
      if (barsSeen >= EMA_WARMUP_BARS) {
        if (price < ema * (1 - EMA_EXIT_BPS / 10_000)) belowCount += 1;
        else belowCount = 0;
      }
      const dropBps = ((high - price) / high) * 10_000;
      if (dropBps >= TRAIL_EXIT_BPS || belowCount >= EMA_EXIT_PERSIST) {
        exitHigh = high;
        belowCount = 0;
        const order: SellInput = { side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
    }

    // Re-entry after an exit: only on a new high above the high we fell from.
    if (heldQty === 0n && exitHigh !== null && price >= exitHigh) {
      const amount = state.cash < room ? state.cash : room;
      exitHigh = null;
      if (amount < MIN_NOTIONAL) return [];
      const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }

    // Dip ladder: scale in cheaper while invested and the trend is intact.
    if (heldQty > 0n) {
      const dropBps = ((high - price) / high) * 10_000;
      for (let i = 0; i < LADDER_LEVELS_BPS.length; i += 1) {
        if (dropBps >= LADDER_LEVELS_BPS[i] && !usedLevels.has(i)) {
          let amount = TRANCHE_USDC;
          if (amount > state.cash) amount = state.cash;
          if (amount > room) amount = room;
          if (amount < MIN_NOTIONAL) return [];
          usedLevels.add(i);
          const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS };
          return [order];
        }
      }
    }

    return [];
  },
});
