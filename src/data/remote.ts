/**
 * Tencent / Sina public quote endpoints.
 *
 * Both are free, key-less and loaded through <script> injection (JSONP style),
 * which avoids browser CORS limits since no backend is available. Data returned
 * here is REAL market data and must be labelled as such (never as simulated).
 * If the network is unreachable the caller keeps the DEMO dataset.
 */

import type { Bar } from './importData';

export type RemoteSource = 'TENCENT' | 'SINA';
export type Period = 'day' | 'week' | 'month';

export interface RemoteQuote {
  symbol: string;
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  pct: number;
  volume: number; // shares
  amount: number; // 亿元
  turnover: number; // %
  marketCap: number; // 亿元
  time: string;
}

export interface RemoteKline {
  symbol: string;
  name: string;
  source: RemoteSource;
  period: Period;
  bars: Bar[];
  quote: RemoteQuote | null;
}

let seq = 0;

function loadScript(src: string, charset?: string, timeout = 12000): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    if (charset) script.charset = charset;
    let timer = 0;
    const cleanup = () => {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
    };
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('行情接口超时，请检查网络或切换数据源'));
    }, timeout);
    script.onload = () => {
      cleanup();
      resolve();
    };
    script.onerror = () => {
      cleanup();
      reject(new Error('行情接口不可达，请切换数据源或稍后重试'));
    };
    document.head.appendChild(script);
  });
}

function globalValue<T>(name: string): T | undefined {
  const bag = window as unknown as Record<string, unknown>;
  const v = bag[name];
  delete bag[name];
  return v as T | undefined;
}

export function normalizeSymbol(input: string): string {
  const s = input.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/^(sh|sz|bj)\d{6}$/.test(s)) return s;
  if (/^\d{6}$/.test(s)) {
    if (s.startsWith('6')) return `sh${s}`;
    if (s.startsWith('0') || s.startsWith('3')) return `sz${s}`;
    if (s.startsWith('4') || s.startsWith('8')) return `bj${s}`;
    return `sh${s}`;
  }
  throw new Error('请输入 6 位 A 股代码，例如 600519 或 sh600519');
}

const SINA_SCALE: Record<Period, number> = { day: 240, week: 1200, month: 7200 };

/**
 * Tencent quote array layout (shared by the JSON `qt` node and the GBK
 * `v_xxx="..."` text): 1=name 3=price 4=prevClose 5=open 6=volume(手)
 * 30=time 31=change 32=pct 33=high 34=low 37=amount(万) 38=turnover 45=marketCap(亿).
 */
function quoteFromParts(p: string[], symbol: string): RemoteQuote | null {
  const price = Number(p[3]);
  if (!Number.isFinite(price) || price <= 0) return null;
  return {
    symbol,
    name: p[1] || symbol.toUpperCase(),
    price,
    prevClose: Number(p[4]) || price,
    open: Number(p[5]) || price,
    high: Number(p[33]) || price,
    low: Number(p[34]) || price,
    change: Number(p[31]) || 0,
    pct: Number(p[32]) || 0,
    volume: (Number(p[6]) || 0) * 100,
    amount: (Number(p[37]) || 0) / 1e4,
    turnover: Number(p[38]) || 0,
    marketCap: Number(p[45]) || 0,
    time: p[30] || '',
  };
}

/** Tencent daily / weekly / monthly adjusted K-line (+ inline UTF-8 quote). */
async function fetchTencentBars(
  symbol: string,
  period: Period,
  count: number,
): Promise<{ bars: Bar[]; quote: RemoteQuote | null }> {
  const varName = `__ku_t_${Date.now()}_${seq++}`;
  const url =
    `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},${period},,,${count},qfq` +
    `&_var=${varName}&_=${Date.now()}`;
  await loadScript(url);

  type Node = Record<string, unknown>;
  const payload = globalValue<{ code?: number; data?: Record<string, Node> }>(varName);
  const node = payload?.data?.[symbol];
  if (!node) throw new Error('腾讯接口未返回该代码的 K 线');
  const rows = (node[`qfq${period}`] ?? node[period]) as unknown;
  if (!Array.isArray(rows) || !rows.length) throw new Error('腾讯接口返回空 K 线');

  const bars: Bar[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    // Tencent order: [date, open, close, high, low, volume(手)]
    const [date, open, close, high, low, volume] = row as string[];
    const bar: Bar = {
      date: String(date),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume) * 100,
    };
    if ([bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite)) bars.push(bar);
  }

  const rawQt = (node.qt as Record<string, unknown> | undefined)?.[symbol];
  const quote = Array.isArray(rawQt) ? quoteFromParts(rawQt as string[], symbol) : null;
  return { bars, quote };
}

/** Sina K-line (10-year depth available, unadjusted). */
async function fetchSinaBars(symbol: string, period: Period, count: number): Promise<Bar[]> {
  const varName = `__ku_s_${Date.now()}_${seq++}`;
  const url =
    `https://quotes.sina.cn/cn/api/jsonp_v2.php/var%20${varName}=/CN_MarketDataService.getKLineData` +
    `?symbol=${symbol}&scale=${SINA_SCALE[period]}&ma=no&datalen=${count}&_=${Date.now()}`;
  await loadScript(url);

  type Row = { day?: string; open?: string; high?: string; low?: string; close?: string; volume?: string };
  const rows = globalValue<Row[]>(varName);
  if (!Array.isArray(rows) || !rows.length) throw new Error('新浪接口返回空 K 线（代码可能不存在）');

  const bars: Bar[] = [];
  for (const r of rows) {
    const bar: Bar = {
      date: String(r.day ?? ''),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume),
    };
    if ([bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite)) bars.push(bar);
  }
  return bars;
}

/** Tencent real-time snapshot (GBK script) — fallback when the K-line JSON has no quote. */
export async function fetchTencentQuote(symbol: string): Promise<RemoteQuote | null> {
  try {
    const bag = window as unknown as Record<string, unknown>;
    delete bag[`v_${symbol}`];
    await loadScript(`https://qt.gtimg.cn/q=${symbol}&_=${Date.now()}`, 'GBK', 10000);
    const text = globalValue<string>(`v_${symbol}`);
    if (typeof text !== 'string' || !text.includes('~')) return null;
    return quoteFromParts(text.split('~'), symbol);
  } catch {
    return null;
  }
}

export interface FetchOptions {
  symbol: string;
  source: RemoteSource;
  period: Period;
  count: number;
}

/** Fetch real bars + best-effort quote snapshot. Throws a readable error on failure. */
export async function fetchRemoteKline(opts: FetchOptions): Promise<RemoteKline> {
  const symbol = normalizeSymbol(opts.symbol);
  const count = Math.min(1023, Math.max(61, Math.round(opts.count)));

  let bars: Bar[];
  let quote: RemoteQuote | null;
  if (opts.source === 'TENCENT') {
    const res = await fetchTencentBars(symbol, opts.period, count);
    bars = res.bars;
    quote = res.quote ?? (await fetchTencentQuote(symbol));
  } else {
    const [sinaBars, snapshot] = await Promise.all([
      fetchSinaBars(symbol, opts.period, count),
      fetchTencentQuote(symbol),
    ]);
    bars = sinaBars;
    quote = snapshot;
  }

  if (bars.length <= 60) throw new Error(`仅获取到 ${bars.length} 根 K 线，无法渲染`);
  bars.sort((a, b) => a.date.localeCompare(b.date));
  const name = quote?.name ?? symbol.toUpperCase();
  return { symbol, name, source: opts.source, period: opts.period, bars, quote };
}

export const QUICK_SYMBOLS: { symbol: string; label: string }[] = [
  { symbol: 'sh600519', label: '贵州茅台' },
  { symbol: 'sz300750', label: '宁德时代' },
  { symbol: 'sz002594', label: '比亚迪' },
  { symbol: 'sh688981', label: '中芯国际' },
  { symbol: 'sz300059', label: '东方财富' },
  { symbol: 'sh601127', label: '赛力斯' },
];
