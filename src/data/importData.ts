/**
 * Local CSV / JSON K-line import.
 *
 * Everything imported here is REAL file content supplied by the user, so the
 * interface must label it as HISTORY (本地导入) and never as live quotes.
 * Supported fields: date / open / high / low / close / volume (amount & code
 * & name are optional). Chinese headers are accepted as well.
 */

import { pctToRgb, type Stock } from './market';

export type DataMode = 'DEMO' | 'HISTORY' | 'LIVE' | 'REPLAY';

export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const HEADER_ALIAS: Record<string, keyof Bar> = {
  date: 'date',
  time: 'date',
  day: 'date',
  日期: 'date',
  时间: 'date',
  open: 'open',
  开盘: 'open',
  开盘价: 'open',
  high: 'high',
  最高: 'high',
  最高价: 'high',
  low: 'low',
  最低: 'low',
  最低价: 'low',
  close: 'close',
  收盘: 'close',
  收盘价: 'close',
  volume: 'volume',
  vol: 'volume',
  成交量: 'volume',
};

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[,%\s]/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

function normalizeRows(rows: Record<string, unknown>[]): Bar[] {
  const bars: Bar[] = [];
  for (const row of rows) {
    const keys = Object.keys(row);
    const mapped: Partial<Record<keyof Bar, unknown>> = {};
    for (const k of keys) {
      const target = HEADER_ALIAS[k.trim().toLowerCase()] ?? HEADER_ALIAS[k.trim()];
      if (target) mapped[target] = row[k];
    }
    const open = num(mapped.open);
    const high = num(mapped.high);
    const low = num(mapped.low);
    const close = num(mapped.close);
    const volume = num(mapped.volume);
    if (![open, high, low, close, volume].every(Number.isFinite)) continue;
    bars.push({
      date: String(mapped.date ?? bars.length),
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return bars;
}

function parseCsv(text: string): Bar[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const split = (line: string) => line.split(line.includes('\t') ? '\t' : ',');
  const head = split(lines[0]).map((h) => h.trim().toLowerCase());
  const hasHeader = head.some((h) => h in HEADER_ALIAS);
  const cols = hasHeader ? head : ['date', 'open', 'high', 'low', 'close', 'volume'];
  const start = hasHeader ? 1 : 0;
  const rows: Record<string, unknown>[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = split(lines[i]);
    const row: Record<string, unknown> = {};
    cols.forEach((c, j) => {
      row[c] = (cells[j] ?? '').trim();
    });
    rows.push(row);
  }
  return normalizeRows(rows);
}

function parseJson(text: string): Bar[] {
  const json: unknown = JSON.parse(text);
  const arr = Array.isArray(json)
    ? json
    : Array.isArray((json as { data?: unknown }).data)
      ? (json as { data: unknown[] }).data
      : Array.isArray((json as { bars?: unknown }).bars)
        ? (json as { bars: unknown[] }).bars
        : [];
  return normalizeRows(arr as Record<string, unknown>[]);
}

export interface ImportResult {
  bars: Bar[];
  name: string;
  code: string;
}

/** Parse a text file by extension; throws a human readable error on failure. */
export function parseKlineFile(fileName: string, text: string): ImportResult {
  const lower = fileName.toLowerCase();
  let bars = lower.endsWith('.json') ? parseJson(text) : parseCsv(text);
  bars = bars.filter((b) => b.high >= b.low && b.low > 0);
  bars.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (bars.length <= 60) {
    throw new Error(`有效 K 线仅 ${bars.length} 根，至少需要 61 根（含 date/open/high/low/close/volume）`);
  }
  const baseName = fileName.replace(/\.[^.]+$/, '');
  return { bars, name: baseName || 'LOCAL DATA', code: 'IMPORT' };
}

function annualVol(closes: number[]): number {
  const n = Math.min(closes.length - 1, 20);
  if (n < 2) return 0;
  const rets: number[] = [];
  for (let i = closes.length - n; i < closes.length; i++) {
    rets.push(closes[i] / closes[i - 1] - 1);
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

/** Convert parsed bars into a Stock shaped object so the K-line engine can render it. */
export function barsToStock(
  result: ImportResult,
  sectorName = '本地导入',
  overrides?: Partial<
    Pick<Stock, 'price' | 'prevClose' | 'pct' | 'open' | 'high' | 'low' | 'volume' | 'amount' | 'turnover' | 'marketCap' | 'floatCap'>
  >,
): Stock {
  const { bars, name, code } = result;
  const total = bars.length;
  const o = new Float32Array(total);
  const h = new Float32Array(total);
  const l = new Float32Array(total);
  const c = new Float32Array(total);
  const v = new Float32Array(total);
  bars.forEach((b, i) => {
    o[i] = b.open;
    h[i] = b.high;
    l[i] = b.low;
    c[i] = b.close;
    v[i] = b.volume;
  });
  const last = bars[total - 1];
  const prev = bars[total - 2];
  const closes = Array.from(c);
  const price = last.close;
  const pct = (price / prev.close - 1) * 100;
  return {
    id: -1,
    code,
    name,
    sectorKey: 'import',
    sectorName,
    price,
    prevClose: prev.close,
    pct,
    open: last.open,
    high: last.high,
    low: last.low,
    volume: last.volume,
    amount: (last.volume * price) / 1e8,
    marketCap: 0,
    turnover: 0,
    floatCap: 0,
    vol20: annualVol(closes),
    beta: 1,
    hist: { o, h, l, c, v },
    spark: closes.slice(-24),
    pos: [0, 0, 0],
    size: 1,
    activity: 0,
    color: pctToRgb(pct),
    ...overrides,
  };
}
