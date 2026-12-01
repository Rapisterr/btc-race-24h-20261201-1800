// Slow EMA-crossover bot for the 24h cbBTC race (agent-fun/bars-replay/v1).
//
// Idea, from backtesting the published dev window (1,440 one-minute bars of
// cbBTC/USDC, $1,000 paper, ~26 bps a full round trip in fees + slippage +
// impact): one-minute bars are mostly noise (about 7 bps of 1-minute return
// standard deviation), so any fast signal whipsaws and bleeds fees -- a
// plain EMA(8)/EMA(21) cross loses over $100 on the dev window in 72 trades.
// The only structures that survive are slow ones that trade a handful of
// times and ride a sustained move:
//
//   - Buy-and-hold makes about +$25 on the dev window (the window rose
//     +2.87%) but keeps the whole drawdown when the window falls instead.
//   - A slow EMA cross keeps most of that upside and sits in cash when the
//     trend is down: EMA(70) over EMA(180) makes +$19.79 on the dev window
//     in 4 trades (max drawdown 2.1%) and only -$2.13 on the same window
//     run backwards as a falling-market stress test, where buy-and-hold
//     loses -$32.15. Neighbouring spans (60-75 / 170-180) all land within
//     a dollar or two of the same result, so the choice is a plateau, not
//     a tuned peak.
//
// Rules:
//   - Indicators: EMA(70) and EMA(180) over each symbol's closes, each
//     starting as the mean of its first span of closes, then moving
//     2 / (span + 1) of the way to each new close. They read every batch,
//     a warm-up's included; while warming up no order is sent.
//   - Entry, on a bar's close (filled at the next open): EMA(70) crosses
//     above EMA(180) (above it now, at or under it on the previous bar),
//     on a symbol it does not hold. Full size: the whole cash balance,
//     capped by the weight room.
//   - Exit, the whole position: EMA(70) crosses back below EMA(180).
//     No take-profit and no trailing stop: on the dev window both cut
//     winning rides short (a 0.8% trailing stop turns +$19.39 into
//     -$15.65) and the cross itself is the exit.
//   - One asset, one open position, at most one order per reply. Each
//     order caps slippage at 100 bps past the close it was decided on,
//     so a fill into a liquidity gap is refused rather than filled for
//     almost nothing; a refused exit is re-sent on the next bar while
//     the cross still holds. A buy is also skipped when its own price
//     impact at the latest close depth would exceed 100 bps (normal is
//     about 7 bps), so a thinned-out pool cannot eat the trade.
//   - Deterministic: float64 arithmetic (+ - * /) only, no clock, no
//     environment, no randomness, so two runs on the same bars give the
//     same orders byte for byte.

import { BPS, runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST_BARS = 70;
const SLOW_BARS = 180;
const MAX_SLIPPAGE_BPS = 100;
/** Never buy when the trade itself would move the pool by more than this:
    at the depth the universe froze a full-size buy costs about 7 bps of
    impact, so 100 bps means the pool has thinned out tenfold -- sit out
    rather than pay it. */
const MAX_IMPACT_BPS = 100;

/** One EMA: the closes it has seen until it starts, then its value. */
interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

interface Series {
  fast: Ema;
  slow: Ema;
  /** fast - slow after the previous bar, once both are set. */
  gap: number | null;
  /** The same after this bar. */
  now: number | null;
  /** The exit signal: set on a cross of EMA(180) above EMA(70), held while EMA(180) stays above. */
  down: boolean;
}

const series = new Map<string, Series>();

function step(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) e.value = e.warm.reduce((a, x) => a + x, 0) / e.span;
}

function push(bar: Bar): Series {
  let s = series.get(bar.symbol);
  if (s === undefined) {
    s = { fast: { span: FAST_BARS, warm: [], value: null }, slow: { span: SLOW_BARS, warm: [], value: null }, gap: null, now: null, down: false };
    series.set(bar.symbol, s);
  }
  const c = Number(bar.c);
  step(s.fast, c);
  step(s.slow, c);
  s.gap = s.now;
  s.now = s.fast.value !== null && s.slow.value !== null ? s.fast.value - s.slow.value : null;
  if (s.now === null || s.now >= 0) s.down = false;
  return s;
}

await runBars({
  onBatch(state, batch) {
    const crossUp = new Set<string>();
    const fresh = new Set<string>();
    for (const bar of batch.bars) {
      const s = push(bar);
      fresh.add(bar.symbol);
      if (s.gap === null || s.now === null) continue;
      if (s.now > 0 && s.gap <= 0) crossUp.add(bar.symbol);
      if (s.now < 0 && s.gap >= 0) s.down = true;
    }
    if (state.warmingUp) return [];
    const { caps, fees } = state.hello;
    const orders: (BuyInput | SellInput)[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (!fresh.has(symbol)) continue;
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        if (series.get(symbol)!.down) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      } else if (crossUp.has(symbol)) {
        let stake = state.equity;
        const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
        if (stake > byWeight) stake = byWeight;
        if (stake > state.cash) stake = state.cash;
        const impact = state.impactBps(symbol, stake);
        if (impact !== null && impact > BigInt(MAX_IMPACT_BPS)) continue;
        if (stake > 0n && stake >= BigInt(fees.min_notional_quote_units)) {
          orders.push({ side: 'buy', symbol, notional_quote_units: stake, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
      if (orders.length >= caps.max_orders_per_bar) break;
    }
    return orders.slice(0, caps.max_orders_per_bar);
  },
});
