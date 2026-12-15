/**
 * K-line strategy optimizer.
 *
 * Runs a small grid of well-known technical strategies against the selected
 * stock's own OHLCV bars and ranks them by a risk-adjusted composite score.
 *
 * Rules are identical to the time-machine engine:
 *  - signals are confirmed on the close of bar i-1
 *  - execution happens on the open of bar i (no look-ahead)
 *  - 0.08% fee is charged on both entry and exit
 *  - prices are raw bars, no slippage / no shorting / long-only
 *
 * Everything is computed locally from the bars available in the browser.
 */

import { boll, macd, rsi, sma } from './indicators';
import type { Stock } from './market';

export interface TradeRec {
  entryIdx: number;
  exitIdx: number;
  entry: number;
  exit: number;
  ret: number; // %
  bars: number;
  open: boolean;
}

export interface EquityPoint {
  i: number;
  strategy: number;
  benchmark: number;
  drawdown: number; // <= 0
  holding: boolean;
}

export interface SegmentStat {
  label: string;
  from: number;
  to: number;
  ret: number; // %
  benchmark: number; // %
}

export interface StrategyMetrics {
  totalReturn: number; // %
  annual: number; // %
  maxDrawdown: number; // % (negative)
  sharpe: number;
  calmar: number;
  volatility: number; // annualised %
  trades: number;
  winRate: number; // %
  profitFactor: number;
  avgWin: number; // %
  avgLoss: number; // %
  avgHold: number; // bars
  exposure: number; // %
  benchmarkReturn: number; // %
  excess: number; // %
}

export interface StrategyCandidate {
  id: string;
  family: string;
  familyEn: string;
  name: string;
  desc: string;
  params: { k: string; v: string }[];
  metrics: StrategyMetrics;
  score: number; // 0..99 relative composite score
  points: EquityPoint[];
  trades: TradeRec[];
  segments: SegmentStat[];
  openPosition: boolean;
}

export interface StrategyOptResult {
  stock: Stock;
  code: string;
  name: string;
  price: number;
  pct: number;
  bars: number;
  sourceLabel: string;
  periodLabel: string;
  tested: number;
  best: StrategyCandidate;
  ranked: StrategyCandidate[];
  generatedAt: string;
}

const FEE = 0.0008;
const MAX_RANKED = 6;

interface SignalSpec {
  id: string;
  family: string;
  familyEn: string;
  name: string;
  desc: string;
  params: { k: string; v: string }[];
  /** desired long exposure, decided on the close of bar i (no look-ahead). */
  long: boolean[];
  /** optional map for row detail */
  tags?: string[];
}

function clamp99(v: number): number {
  return Math.max(1, Math.min(99, Math.round(v)));
}

function scoreOf(m: StrategyMetrics): number {
  const dd = Math.abs(m.maxDrawdown);
  let raw =
    m.annual * 0.32 +
    m.sharpe * 16 +
    m.calmar * 4 +
    m.totalReturn * 0.18 +
    m.excess * 0.16 +
    m.winRate * 0.14 -
    dd * 0.42;
  if (m.trades < 2) raw -= 30;
  if (m.trades > 36) raw -= (m.trades - 36) * 0.6;
  if (m.exposure < 10) raw -= 20;
  return clamp99(48 + raw * 0.42);
}

function downsample<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr;
  const out: T[] = [];
  const step = (arr.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(arr[Math.round(i * step)]);
  return out;
}

interface RawArrays {
  o: number[];
  h: number[];
  l: number[];
  c: number[];
}

function extract(stock: Stock): RawArrays {
  const { o, h, l, c } = stock.hist;
  return {
    o: Array.from(o),
    h: Array.from(h),
    l: Array.from(l),
    c: Array.from(c),
  };
}

/** Core backtest: executes desired exposure decided on the previous close. */
function runBacktest(bars: RawArrays, long: boolean[]): {
  points: EquityPoint[];
  trades: TradeRec[];
  metrics: StrategyMetrics;
  openPosition: boolean;
} {
  const { o, c } = bars;
  const n = c.length;
  const points: EquityPoint[] = [];
  const trades: TradeRec[] = [];
  let equity = 1;
  let bench = 1;
  let peak = 1;
  let maxDD = 0;
  let holding = false;
  let entryIdx = 0;
  let entryPrice = 0;
  let entryEquity = 1;
  let exposureDays = 0;
  let closedWins = 0;
  let closedLosses = 0;
  let grossProfit = 0; // sum of profitable trade returns (fraction)
  let grossLoss = 0; // sum of |losing trade returns| (fraction)
  let winSum = 0;
  let lossSum = 0;
  let holdBars = 0;
  const dailyRets: number[] = [];

  if (n < 3) {
    return {
      points,
      trades,
      openPosition: false,
      metrics: {
        totalReturn: 0,
        annual: 0,
        maxDrawdown: 0,
        sharpe: 0,
        calmar: 0,
        volatility: 0,
        trades: 0,
        winRate: 0,
        profitFactor: 0,
        avgWin: 0,
        avgLoss: 0,
        avgHold: 0,
        exposure: 0,
        benchmarkReturn: 0,
        excess: 0,
      },
    };
  }

  for (let i = 1; i < n; i++) {
    const want = !!long[i - 1];
    const prevEq = equity;
    const dayStartHolding = holding;

    if (holding && want) {
      equity *= c[i] / c[i - 1];
      exposureDays++;
    } else if (holding && !want) {
      // exit at today's open
      equity *= o[i] / c[i - 1];
      equity *= 1 - FEE;
      exposureDays++;
      const ret = (equity / entryEquity - 1) * 100;
      trades.push({
        entryIdx,
        exitIdx: i,
        entry: entryPrice,
        exit: o[i],
        ret,
        bars: i - entryIdx,
        open: false,
      });
      if (ret >= 0) {
        closedWins++;
        grossProfit += ret / 100;
        winSum += ret;
      } else {
        closedLosses++;
        grossLoss += -ret / 100;
        lossSum += -ret;
      }
      holdBars += i - entryIdx;
      holding = false;
    } else if (!holding && want) {
      // enter at today's open, mark to today's close
      equity *= 1 - FEE;
      entryEquity = equity;
      equity *= c[i] / o[i];
      holding = true;
      entryIdx = i;
      entryPrice = o[i];
      exposureDays++;
    }

    bench *= c[i] / c[i - 1];
    peak = Math.max(peak, equity);
    const dd = equity / peak - 1;
    maxDD = Math.min(maxDD, dd);

    dailyRets.push(prevEq > 0 ? equity / prevEq - 1 : 0);
    points.push({
      i,
      strategy: equity,
      benchmark: bench,
      drawdown: dd,
      holding: holding || (dayStartHolding && !holding),
    });
  }

  // mark an open position to market at the last close for trade statistics
  if (holding) {
    const ret = (equity / entryEquity - 1) * 100;
    trades.push({
      entryIdx,
      exitIdx: n - 1,
      entry: entryPrice,
      exit: c[n - 1],
      ret,
      bars: n - 1 - entryIdx,
      open: true,
    });
    if (ret >= 0) {
      closedWins++;
      grossProfit += ret / 100;
      winSum += ret;
    } else {
      closedLosses++;
      grossLoss += -ret / 100;
      lossSum += -ret;
    }
    holdBars += n - 1 - entryIdx;
  }

  const totalTrades = trades.length;
  const wins = closedWins;
  const losses = closedLosses;
  const spanYears = Math.max(0.25, (n - 1) / 252);
  const annual = (Math.pow(Math.max(equity, 1e-6), 1 / spanYears) - 1) * 100;
  const mean = dailyRets.reduce((a, b) => a + b, 0) / Math.max(1, dailyRets.length);
  const varr =
    dailyRets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, dailyRets.length);
  const sd = Math.sqrt(varr);
  const sharpe = sd > 0 ? (mean / sd) * Math.sqrt(252) : 0;
  const volatility = sd * Math.sqrt(252) * 100;
  const totalReturn = (equity - 1) * 100;
  const benchmarkReturn = (bench - 1) * 100;
  const maxDrawdown = maxDD * 100;
  const calmar = maxDrawdown < -1e-6 ? annual / Math.abs(maxDrawdown) : annual > 0 ? 99 : 0;

  return {
    points,
    trades,
    openPosition: holding,
    metrics: {
      totalReturn,
      annual,
      maxDrawdown,
      sharpe,
      calmar,
      volatility,
      trades: totalTrades,
      winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
      profitFactor: grossLoss > 1e-9 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0,
      avgWin: wins > 0 ? winSum / wins : 0,
      avgLoss: losses > 0 ? lossSum / losses : 0,
      avgHold: totalTrades > 0 ? holdBars / totalTrades : 0,
      exposure: (exposureDays / Math.max(1, n - 1)) * 100,
      benchmarkReturn,
      excess: totalReturn - benchmarkReturn,
    },
  };
}

function buildSegments(points: EquityPoint[]): SegmentStat[] {
  if (points.length < 8) return [];
  const parts = 4;
  const out: SegmentStat[] = [];
  for (let p = 0; p < parts; p++) {
    const from = Math.floor((p * points.length) / parts);
    const to = Math.min(points.length - 1, Math.floor(((p + 1) * points.length) / parts) - 1);
    if (to <= from) continue;
    const baseS = from === 0 ? 1 : points[from - 1].strategy;
    const baseB = from === 0 ? 1 : points[from - 1].benchmark;
    const z = points[to];
    out.push({
      label: `第 ${p + 1} 段`,
      from,
      to,
      ret: (z.strategy / baseS - 1) * 100,
      benchmark: (z.benchmark / baseB - 1) * 100,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  strategy grid                                                     */
/* ------------------------------------------------------------------ */

function buildSignals(bars: RawArrays): SignalSpec[] {
  const { c, h, l } = bars;
  const n = c.length;
  const out: SignalSpec[] = [];

  /* ---------- 1. dual moving average ---------- */
  const maPeriods = [3, 5, 8, 10, 13, 20, 30, 40, 60];
  const maMap = new Map<number, number[]>();
  for (const p of maPeriods) if (p < n) maMap.set(p, sma(c, p));
  const usable = [...maMap.keys()].sort((a, b) => a - b);

  for (let a = 0; a < usable.length; a++) {
    for (let b = a + 1; b < usable.length; b++) {
      const fast = usable[a];
      const slow = usable[b];
      if (slow < fast * 1.6) continue;
      const f = maMap.get(fast)!;
      const s = maMap.get(slow)!;
      const long = new Array<boolean>(n).fill(false);
      for (let i = 0; i < n; i++) {
        long[i] = isFinite(f[i]) && isFinite(s[i]) && f[i] > s[i];
      }
      out.push({
        id: `ma-${fast}-${slow}`,
        family: '双均线',
        familyEn: 'DUAL MA',
        name: `双均线 ${fast}/${slow}`,
        desc: `MA${fast} 上穿 MA${slow} 做多，跌破离场`,
        params: [
          { k: 'FAST', v: `MA${fast}` },
          { k: 'SLOW', v: `MA${slow}` },
        ],
        long,
      });
    }
  }

  /* ---------- 2. MACD cross ---------- */
  const macdSets: [number, number, number][] = [
    [12, 26, 9],
    [6, 13, 5],
    [5, 34, 5],
  ];
  for (const [fast, slow, signal] of macdSets) {
    if (n <= slow + signal) continue;
    const m = macd(c, fast, slow, signal);
    const long = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) {
      long[i] = isFinite(m.dif[i]) && isFinite(m.dea[i]) && m.dif[i] > m.dea[i];
    }
    out.push({
      id: `macd-${fast}-${slow}-${signal}`,
      family: 'MACD 金叉',
      familyEn: 'MACD',
      name: `MACD ${fast}/${slow}/${signal}`,
      desc: 'DIF 在零轴上方或金叉后持有，死叉离场',
      params: [
        { k: 'FAST', v: `${fast}` },
        { k: 'SLOW', v: `${slow}` },
        { k: 'SIGNAL', v: `${signal}` },
      ],
      long,
    });
  }

  /* ---------- 3. RSI mean reversion ---------- */
  const rsiPeriods = [6, 14];
  const rsiMap = new Map<number, number[]>();
  for (const p of rsiPeriods) if (n > p) rsiMap.set(p, rsi(c, p));
  for (const [period, arr] of rsiMap) {
    for (const os of [25, 30, 35]) {
      for (const ob of [50, 55, 65]) {
        if (ob <= os) continue;
        const long = new Array<boolean>(n).fill(false);
        let state = false;
        for (let i = 0; i < n; i++) {
          const r = arr[i];
          if (isFinite(r)) {
            if (!state && r <= os) state = true;
            else if (state && r >= ob) state = false;
          }
          long[i] = state;
        }
        out.push({
          id: `rsi-${period}-${os}-${ob}`,
          family: 'RSI 超卖回归',
          familyEn: 'RSI REVERSION',
          name: `RSI(${period}) ${os}/${ob}`,
          desc: `RSI 跌破 ${os} 抄底，回升至 ${ob} 止盈`,
          params: [
            { k: 'PERIOD', v: `${period}` },
            { k: 'OVERSOLD', v: `${os}` },
            { k: 'OVERBOUGHT', v: `${ob}` },
          ],
          long,
        });
      }
    }
  }

  /* ---------- 4. BOLL channel ---------- */
  for (const period of [16, 20]) {
    if (n <= period) continue;
    const b = boll(c, period, 2);
    // breakout: close above upper band → long, back below mid → flat
    const breakout = new Array<boolean>(n).fill(false);
    let stB = false;
    for (let i = 0; i < n; i++) {
      if (isFinite(b.upper[i])) {
        if (!stB && c[i] > b.upper[i]) stB = true;
        else if (stB && c[i] < b.mid[i]) stB = false;
      }
      breakout[i] = stB;
    }
    out.push({
      id: `boll-break-${period}`,
      family: 'BOLL 通道突破',
      familyEn: 'BOLL BREAKOUT',
      name: `BOLL(${period},2) 突破`,
      desc: '收盘突破上轨追多，回落中轨离场',
      params: [
        { k: 'PERIOD', v: `${period}` },
        { k: 'MULT', v: '2.0' },
      ],
      long: breakout,
    });

    // mean reversion: close below lower band → long, back above mid → flat
    const revert = new Array<boolean>(n).fill(false);
    let stR = false;
    for (let i = 0; i < n; i++) {
      if (isFinite(b.lower[i])) {
        if (!stR && c[i] < b.lower[i]) stR = true;
        else if (stR && c[i] > b.mid[i]) stR = false;
      }
      revert[i] = stR;
    }
    out.push({
      id: `boll-rev-${period}`,
      family: 'BOLL 均值回归',
      familyEn: 'BOLL REVERSION',
      name: `BOLL(${period},2) 回归`,
      desc: '收盘跌破下轨低吸，回归中轨离场',
      params: [
        { k: 'PERIOD', v: `${period}` },
        { k: 'MULT', v: '2.0' },
      ],
      long: revert,
    });
  }

  /* ---------- 5. Donchian breakout ---------- */
  for (const entryN of [10, 20, 30]) {
    if (n <= entryN + 5) continue;
    for (const exitN of [5, 10]) {
      const long = new Array<boolean>(n).fill(false);
      let state = false;
      for (let i = 1; i < n; i++) {
        if (i < entryN) {
          long[i] = false;
          continue;
        }
        let hh = -Infinity;
        for (let j = i - entryN; j < i; j++) hh = Math.max(hh, h[j]);
        let ll = Infinity;
        const back = Math.min(exitN, i);
        for (let j = i - back; j < i; j++) ll = Math.min(ll, l[j]);
        if (!state && c[i] > hh) state = true;
        else if (state && c[i] < ll) state = false;
        long[i] = state;
      }
      out.push({
        id: `don-${entryN}-${exitN}`,
        family: '唐奇安突破',
        familyEn: 'DONCHIAN',
        name: `唐奇安 ${entryN}/${exitN}`,
        desc: `突破前 ${entryN} 日高点做多，跌破 ${exitN} 日低点离场`,
        params: [
          { k: 'ENTRY', v: `${entryN}D` },
          { k: 'EXIT', v: `${exitN}D` },
        ],
        long,
      });
    }
  }

  return out;
}

function evaluate(spec: SignalSpec, bars: RawArrays): StrategyCandidate {
  const bt = runBacktest(bars, spec.long);
  const m = bt.metrics;
  const score = scoreOf(m);
  const openPosition = bt.openPosition;
  return {
    id: spec.id,
    family: spec.family,
    familyEn: spec.familyEn,
    name: spec.name,
    desc: spec.desc,
    params: spec.params,
    metrics: m,
    score,
    points: downsample(bt.points, 220),
    trades: bt.trades,
    segments: buildSegments(bt.points),
    openPosition,
  };
}

/* ------------------------------------------------------------------ */
/*  public API + cache                                                */
/* ------------------------------------------------------------------ */

const cache = new Map<string, StrategyOptResult>();

export interface StrategyOptMeta {
  sourceLabel?: string;
  periodLabel?: string;
}

export function buildStrategyOpt(stock: Stock, meta?: StrategyOptMeta): StrategyOptResult {
  const bars = stock.hist.c.length;
  const key = `${stock.code}|${stock.id}|${bars}|${stock.price.toFixed(3)}|${stock.hist.c[bars - 1]?.toFixed(3) ?? ''}`;
  const hit = cache.get(key);
  if (hit && hit.stock === stock) return hit;

  const raw = extract(stock);
  const specs = buildSignals(raw);
  const candidates: StrategyCandidate[] = [];
  let tested = 0;

  for (const spec of specs) {
    if (spec.long.length !== raw.c.length) continue;
    tested++;
    candidates.push(evaluate(spec, raw));
  }

  // fallback when the window is too short for any indicator
  if (!candidates.length) {
    const flat = new Array<boolean>(raw.c.length).fill(false);
    const fallbackSpec: SignalSpec = {
      id: 'cash',
      family: '空仓观望',
      familyEn: 'CASH',
      name: '空仓观望',
      desc: 'K 线窗口不足，暂无可用策略信号',
      params: [],
      long: flat,
    };
    candidates.push(evaluate(fallbackSpec, raw));
    tested = 1;
  }

  candidates.sort((a, b) => b.score - a.score || b.metrics.totalReturn - a.metrics.totalReturn);
  const ranked = candidates.slice(0, MAX_RANKED);
  const best = ranked[0];

  const sourceLabel =
    meta?.sourceLabel ?? (stock.id === -1 ? '本地行情' : 'DEMO · 模拟数据');
  const periodLabel = meta?.periodLabel ?? '日';

  const result: StrategyOptResult = {
    stock,
    code: stock.code,
    name: stock.name,
    price: stock.price,
    pct: stock.pct,
    bars,
    sourceLabel,
    periodLabel,
    tested,
    best,
    ranked,
    generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
  };

  cache.set(key, result);
  if (cache.size > 8) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return result;
}
