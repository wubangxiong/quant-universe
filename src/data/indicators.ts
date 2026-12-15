/**
 * Technical indicators. All computed from real OHLCV arrays
 * (synthetic bars in DEMO mode, imported bars in HISTORY mode).
 */

export function sma(values: ArrayLike<number>, period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: ArrayLike<number>, period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export interface MacdResult {
  dif: number[];
  dea: number[];
  hist: number[];
}

export function macd(closes: ArrayLike<number>, fast = 12, slow = 26, signal = 9): MacdResult {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const dif = closes.length ? ef.map((v, i) => v - es[i]) : [];
  const dea = ema(dif, signal);
  const hist = dif.map((v, i) => (isNaN(v) || isNaN(dea[i]) ? NaN : (v - dea[i]) * 2));
  return { dif, dea, hist };
}

export function rsi(closes: ArrayLike<number>, period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export interface BollResult {
  mid: number[];
  upper: number[];
  lower: number[];
}

export function boll(closes: ArrayLike<number>, period = 20, mult = 2): BollResult {
  const mid = sma(closes, period);
  const upper: number[] = new Array(closes.length).fill(NaN);
  const lower: number[] = new Array(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / period);
    upper[i] = mid[i] + sd * mult;
    lower[i] = mid[i] - sd * mult;
  }
  return { mid, upper, lower };
}

/** Annualised realised volatility, in percent. */
export function volatility(closes: ArrayLike<number>, period = 20): number {
  if (closes.length < period + 1) return 0;
  const rets: number[] = [];
  for (let i = closes.length - period; i < closes.length; i++) {
    rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const varr = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(varr) * Math.sqrt(252) * 100;
}

export interface ProfileBin {
  price: number;
  weight: number;
}

/**
 * Volume-by-price distribution. Estimated from OHLCV bars only (no tick data),
 * therefore labelled as an estimate in the UI.
 */
export function volumeProfile(
  highs: ArrayLike<number>,
  lows: ArrayLike<number>,
  closes: ArrayLike<number>,
  volumes: ArrayLike<number>,
  bins = 48,
): ProfileBin[] {
  let min = Infinity;
  let max = -Infinity;
  const n = closes.length;
  for (let i = 0; i < n; i++) {
    if (lows[i] < min) min = lows[i];
    if (highs[i] > max) max = highs[i];
  }
  if (!isFinite(min) || max <= min) return [];
  const step = (max - min) / bins;
  const acc = new Float64Array(bins);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, Math.floor((lows[i] - min) / step));
    const hi = Math.min(bins - 1, Math.floor((highs[i] - min) / step));
    const span = Math.max(1, hi - lo + 1);
    for (let b = lo; b <= hi; b++) acc[b] += volumes[i] / span;
  }
  const out: ProfileBin[] = [];
  for (let b = 0; b < bins; b++) out.push({ price: min + step * (b + 0.5), weight: acc[b] });
  return out;
}

export function lastValid(arr: number[]): number {
  for (let i = arr.length - 1; i >= 0; i--) if (isFinite(arr[i])) return arr[i];
  return 0;
}

export function avgVolume(volumes: ArrayLike<number>, period: number): number {
  const n = volumes.length;
  let s = 0;
  const from = Math.max(0, n - period);
  for (let i = from; i < n; i++) s += volumes[i];
  return s / Math.max(1, n - from);
}

export function formatAmount(yi: number): string {
  if (yi >= 10000) return (yi / 10000).toFixed(2) + ' 万亿';
  return yi.toFixed(yi >= 100 ? 0 : 1) + ' 亿';
}

export function formatVol(shares: number): string {
  if (shares >= 1e8) return (shares / 1e8).toFixed(2) + ' 亿手';
  if (shares >= 1e4) return (shares / 1e4).toFixed(1) + ' 万手';
  return shares.toFixed(0);
}

export function pctText(v: number): string {
  return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}
