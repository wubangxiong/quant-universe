/**
 * Ten-year index history + dual moving-average backtest.
 * Bars are synthetic (fixed seed) but the engine is exactly the one used for
 * imported real history: signal on close, execution on the NEXT open, fees applied.
 */

import { gauss, mulberry32 } from './prng';

export interface IndexBar {
  date: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface EquityPoint {
  date: string;
  strategy: number;
  benchmark: number;
  drawdown: number;
  holding: boolean;
}

export interface BacktestMetrics {
  annual: number;
  maxDrawdown: number;
  sharpe: number;
  trades: number;
  winRate: number;
  exposure: number;
  totalReturn: number;
  benchmarkReturn: number;
}

export interface BacktestResult {
  points: EquityPoint[];
  metrics: BacktestMetrics;
  years: { year: number; ret: number; volatility: number }[];
}

interface Regime {
  drift: number;
  vol: number;
  volMul: number;
}

function regimeFor(year: number, month: number, day: number): Regime {
  if (year === 2015) {
    if (month < 6 || (month === 6 && day <= 12)) return { drift: 0.0038, vol: 0.018, volMul: 1.9 };
    return { drift: -0.0052, vol: 0.031, volMul: 2.4 };
  }
  switch (year) {
    case 2016:
      return { drift: 0.0002, vol: 0.016, volMul: 1.4 };
    case 2017:
      return { drift: 0.0012, vol: 0.0085, volMul: 1.0 };
    case 2018:
      return { drift: -0.0021, vol: 0.0135, volMul: 1.2 };
    case 2019:
      return { drift: 0.0021, vol: 0.0125, volMul: 1.35 };
    case 2020:
      return { drift: 0.0015, vol: 0.0165, volMul: 1.6 };
    case 2021:
      return { drift: month < 12 ? 0.0011 : -0.0012, vol: 0.0125, volMul: 1.5 };
    case 2022:
      return { drift: -0.0017, vol: 0.0128, volMul: 1.25 };
    case 2023:
      return { drift: -0.0006, vol: 0.0095, volMul: 1.0 };
    case 2024:
      return { drift: 0.0009, vol: 0.0135, volMul: 1.3 };
    case 2025:
      return { drift: 0.0018, vol: 0.0115, volMul: 1.5 };
    default:
      return { drift: 0.0012, vol: 0.0105, volMul: 1.45 };
  }
}

export function generateIndexHistory(): IndexBar[] {
  const rng = mulberry32(0x51a5e);
  const bars: IndexBar[] = [];
  const d = new Date(2015, 0, 5);
  const end = new Date(2026, 11, 11);
  let price = 3258;
  let prev = price;

  while (d <= end) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) {
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const date = d.getDate();
      const regime = regimeFor(year, month, date);

      let r = regime.drift + gauss(rng) * regime.vol;
      // mean reversion keeps the decade inside a credible band
      r -= Math.log(price / 3400) * 0.0009;
      r = Math.max(-0.088, Math.min(0.088, r));

      // structural shocks
      const key = `${year}-${month}-${date}`;
      if (key === '2020-2-3') r = -0.0772;
      if (key === '2024-10-8') r = 0.0459;
      if (key === '2015-8-24') r = -0.0849;

      const close = prev * (1 + r);
      const open = prev * (1 + gauss(rng) * regime.vol * 0.45);
      const span = Math.max(Math.abs(close - open), close * regime.vol * 0.55);
      const high = Math.max(open, close) + Math.abs(gauss(rng)) * span * 0.6;
      const low = Math.min(open, close) - Math.abs(gauss(rng)) * span * 0.6;
      const vol = 2.6e8 * regime.volMul * (0.65 + Math.abs(r) * 22 + rng() * 0.5);

      bars.push({
        date: `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`,
        o: open,
        h: high,
        l: Math.max(400, low),
        c: close,
        v: vol,
      });
      prev = close;
      price = close;
    }
    d.setDate(d.getDate() + 1);
  }
  return bars;
}

function smaAt(values: number[], i: number, period: number): number {
  if (i < period) return NaN;
  let s = 0;
  for (let j = i - period + 1; j <= i; j++) s += values[j];
  return s / period;
}

export function backtestDualMA(
  bars: IndexBar[],
  fast = 10,
  slow = 40,
  fee = 0.0008,
): BacktestResult {
  const closes = bars.map((b) => b.c);
  const n = bars.length;
  const points: EquityPoint[] = [];
  let equity = 1;
  let bench = 1;
  let holding = false;
  let cooldown = false;
  let trades = 0;
  let wins = 0;
  let entryEquity = 1;
  let exposureDays = 0;
  let peak = 1;
  let maxDD = 0;

  const dailyRets: number[] = [];

  for (let i = 1; i < n; i++) {
    // position held from previous close
    const dayRet = bars[i].c / bars[i - 1].c - 1;

    // decide using data available at bar i-1 close
    const f = smaAt(closes, i - 1, fast);
    const s = smaAt(closes, i - 1, slow);
    const wantLong = isFinite(f) && isFinite(s) ? f > s : false;

    if (holding) {
      equity *= 1 + dayRet;
      exposureDays++;
    }
    bench *= 1 + dayRet;

    // rebalance at today's open (next-open execution, no look-ahead on the signal)
    if (wantLong !== holding) {
      const openGap = bars[i].o / bars[i - 1].c - 1;
      const cost = fee;
      if (wantLong) {
        equity *= 1 + openGap;
        equity *= 1 - cost;
        holding = true;
        entryEquity = equity;
        trades++;
        cooldown = false;
      } else {
        equity *= 1 + openGap;
        equity *= 1 - cost;
        if (equity > entryEquity) wins++;
        holding = false;
        cooldown = true;
      }
    }

    peak = Math.max(peak, equity);
    const dd = equity / peak - 1;
    maxDD = Math.min(maxDD, dd);

    const prevEq = points.length ? points[points.length - 1].strategy : 1;
    dailyRets.push(equity / prevEq - 1);

    points.push({
      date: bars[i].date,
      strategy: equity,
      benchmark: bench,
      drawdown: dd,
      holding,
    });
    void cooldown;
  }

  const years = n / 252;
  const annual = Math.pow(equity, 1 / years) - 1;
  const mean = dailyRets.reduce((a, b) => a + b, 0) / Math.max(1, dailyRets.length);
  const varSum = dailyRets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, dailyRets.length);
  const sd = Math.sqrt(varSum);
  const sharpe = sd > 0 ? (mean / sd) * Math.sqrt(252) : 0;

  const yearMap = new Map<number, number[]>();
  for (let i = 1; i < n; i++) {
    const y = Number(bars[i].date.slice(0, 4));
    const arr = yearMap.get(y) || [];
    arr.push(bars[i].c / bars[i - 1].c - 1);
    yearMap.set(y, arr);
  }
  const yearStats = [...yearMap.entries()].map(([year, rets]) => {
    const m = rets.reduce((a, b) => a + b, 0) / rets.length;
    const v = Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / rets.length);
    return { year, ret: (Math.exp(m * rets.length) - 1) * 100, volatility: v * Math.sqrt(252) * 100 };
  });

  return {
    points,
    metrics: {
      annual: annual * 100,
      maxDrawdown: maxDD * 100,
      sharpe,
      trades,
      winRate: trades ? (wins / trades) * 100 : 0,
      exposure: (exposureDays / Math.max(1, n)) * 100,
      totalReturn: (equity - 1) * 100,
      benchmarkReturn: (bench - 1) * 100,
    },
    years: yearStats,
  };
}

let cache: { bars: IndexBar[]; bt: BacktestResult } | null = null;

export function getTimeMachine() {
  if (!cache) {
    const bars = generateIndexHistory();
    cache = { bars, bt: backtestDualMA(bars, 10, 40) };
  }
  return cache;
}
