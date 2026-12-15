/**
 * Deterministic synthetic market generator.
 *
 * IMPORTANT: every value produced here is SIMULATED (演示数据). It is generated
 * from a fixed seed so that recordings are reproducible. It is never labelled as
 * real-time or real market data anywhere in the interface.
 */

import { CORRELATION, SECTORS, type SectorDef } from './industries';
import { gauss, mulberry32, clamp, randRange } from './prng';

export const HISTORY_DAYS = 180;
export const SEED = 20261213;

export interface History {
  o: Float32Array;
  h: Float32Array;
  l: Float32Array;
  c: Float32Array;
  v: Float32Array;
}

export interface Stock {
  id: number;
  code: string;
  name: string;
  sectorKey: string;
  sectorName: string;
  price: number;
  prevClose: number;
  pct: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  amount: number; // 亿元
  marketCap: number; // 亿元
  turnover: number; // %
  floatCap: number;
  vol20: number;
  beta: number;
  hist: History;
  spark: number[];
  /** universe layout */
  pos: [number, number, number];
  size: number;
  activity: number;
  color: string;
}

export interface SectorStat {
  key: string;
  name: string;
  en: string;
  tone: string;
  count: number;
  avgPct: number;
  amount: number;
  leader: Stock;
  leaders: Stock[];
  strength: number; // 0..100
  anchor: [number, number, number];
}

export interface MarketStats {
  total: number;
  advancers: number;
  decliners: number;
  flat: number;
  limitUp: number;
  limitDown: number;
  totalAmount: number;
  totalCap: number;
  indexPct: number;
  medianPct: number;
  breadth: number;
}

export interface MarketData {
  stocks: Stock[];
  sectors: SectorStat[];
  stats: MarketStats;
  correlations: number[][];
  seeded: true;
  generatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* names                                                                      */
/* -------------------------------------------------------------------------- */

const PREFIX = [
  '华', '中', '国', '长', '金', '光', '星', '海', '天', '联', '创', '新', '恒', '东', '南', '北',
  '科', '云', '智', '睿', '鼎', '泰', '瑞', '宏', '博', '中', '安', '远', '振', '晶', '锐', '铭',
  '德', '润', '万', '盛', '高', '维', '拓', '广', '立', '正', '普', '思', '特', '易', '汇', '昇',
];

const SECOND = [
  '芯', '宇', '信', '达', '威', '腾', '泰', '源', '光', '电', '科', '创', '海', '科', '微', '能',
  '航', '辰', '图', '联', '生', '物', '医', '药', '金', '融', '农', '工', '装', '备', '数', '据',
];

const SUFFIX: Record<string, string[]> = {
  semi: ['微电子', '半导体', '晶圆', '芯科', '光电'],
  ai: ['智能', '智算', '算法', '数智', '科技'],
  robot: ['机器人', '自动化', '精密', '伺服', '智造'],
  energy: ['新能源', '储能', '锂电', '光伏', '动力'],
  space: ['航天', '星空', '卫星', '宇航', '空天'],
  consumer: ['食品', '家居', '商贸', '乳业', '酒业'],
  pharma: ['医药', '生物', '医疗', '制药', '基因'],
  finance: ['证券', '银行', '保险', '金控', '资本'],
  defense: ['重工', '军工', '装备', '防务', '特钢'],
  metal: ['有色', '矿业', '稀土', '新材', '资源'],
  auto: ['汽车', '零部件', '传动', '车联', '底盘'],
  media: ['传媒', '文化', '影视', '数娱', '出版'],
};

function makeName(rng: () => number, sector: SectorDef, used: Set<string>): string {
  const sfx = SUFFIX[sector.key];
  for (let i = 0; i < 60; i++) {
    const name =
      PREFIX[Math.floor(rng() * PREFIX.length)] +
      SECOND[Math.floor(rng() * SECOND.length)] +
      sfx[Math.floor(rng() * sfx.length)];
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  return '量化' + Math.floor(rng() * 9000 + 1000);
}

/* -------------------------------------------------------------------------- */
/* layout                                                                     */
/* -------------------------------------------------------------------------- */

const UNIVERSE_RADIUS = 27;

function fibonacciSphere(i: number, n: number, radius: number): [number, number, number] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = golden * i;
  return [Math.cos(theta) * r * radius, y * radius, Math.sin(theta) * r * radius];
}

/* -------------------------------------------------------------------------- */
/* colour                                                                     */
/* -------------------------------------------------------------------------- */

const UP_DEEP = [255, 48, 79];
const UP_HOT = [255, 145, 120];
const DOWN_DEEP = [0, 230, 138];
const DOWN_HOT = [120, 255, 210];
const FLAT = [140, 165, 185];
const GOLD = [255, 209, 102];

function mix(a: number[], b: number[], t: number): number[] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function pctToRgb(pct: number): string {
  if (Math.abs(pct) < 0.05) {
    return `rgb(${FLAT.map(Math.round).join(',')})`;
  }
  const t = clamp(Math.abs(pct) / 7, 0, 1);
  const c = pct > 0 ? mix(UP_DEEP, UP_HOT, t * 0.75) : mix(DOWN_DEEP, DOWN_HOT, t * 0.7);
  if (pct > 9.7) return `rgb(${GOLD.map(Math.round).join(',')})`;
  return `rgb(${c.map(Math.round).join(',')})`;
}

/* -------------------------------------------------------------------------- */
/* generator                                                                  */
/* -------------------------------------------------------------------------- */

export function generateMarket(): MarketData {
  const rng = mulberry32(SEED);

  // market factor: 180 daily returns with regime shift (last 40 days stronger)
  const marketFactor = new Float32Array(HISTORY_DAYS);
  for (let d = 0; d < HISTORY_DAYS; d++) {
    const drift = d > HISTORY_DAYS - 40 ? 0.0022 : 0.0003;
    const vol = d > HISTORY_DAYS - 40 ? 0.0105 : 0.0092;
    marketFactor[d] = drift + gauss(rng) * vol;
  }
  // a sharp two-day pullback for visual drama
  const dip = HISTORY_DAYS - 61;
  if (dip > 0) {
    marketFactor[dip] = -0.021;
    marketFactor[dip + 1] = -0.017;
  }

  const stocks: Stock[] = [];
  const used = new Set<string>();
  let id = 0;

  SECTORS.forEach((sector, sIdx) => {
    const anchorBase = fibonacciSphere(sIdx, SECTORS.length, UNIVERSE_RADIUS);
    const anchor: [number, number, number] = [
      anchorBase[0],
      anchorBase[1] + sector.lift * 5.5,
      anchorBase[2],
    ];
    const clusterR = 3.6 + Math.sqrt(sector.count) * 0.62;

    for (let k = 0; k < sector.count; k++) {
      const beta = randRange(rng, 0.55, 1.6) * (sector.key === 'finance' ? 0.62 : 1);
      const idioVol = 0.011 * sector.vol * randRange(rng, 0.55, 1.35);

      let price = clamp(Math.exp(randRange(rng, 0.9, 4.4)), 3.2, 260);
      const startPrice = price;

      const o = new Float32Array(HISTORY_DAYS);
      const h = new Float32Array(HISTORY_DAYS);
      const l = new Float32Array(HISTORY_DAYS);
      const c = new Float32Array(HISTORY_DAYS);
      const v = new Float32Array(HISTORY_DAYS);

      let prev = price;
      const baseTurnover = randRange(rng, 0.004, 0.055);

      for (let d = 0; d < HISTORY_DAYS; d++) {
        let r = beta * marketFactor[d] + sector.bias + gauss(rng) * idioVol;
        // mean reversion toward the start price keeps the universe visually balanced
        const dev = Math.log(prev / startPrice);
        r -= dev * 0.012;
        r = clamp(r, -0.099, 0.099);

        const close = prev * (1 + r);
        const gap = gauss(rng) * idioVol * 0.35;
        const open = prev * (1 + gap);
        const span = Math.max(Math.abs(close - open), close * idioVol * 0.5);
        const high = Math.max(open, close) + Math.abs(gauss(rng)) * span * 0.55;
        const low = Math.min(open, close) - Math.abs(gauss(rng)) * span * 0.55;

        o[d] = open;
        h[d] = high;
        l[d] = Math.max(1.2, low);
        c[d] = close;
        v[d] = Math.max(1e4, baseTurnover * (0.6 + Math.abs(r) * 55 + rng() * 0.9) * 1e7);

        prev = close;
      }

      price = c[HISTORY_DAYS - 1];
      const prevClose = c[HISTORY_DAYS - 2];
      let pct = (price / prevClose - 1) * 100;

      const shares = Math.max(1.2, clamp(Math.exp(randRange(rng, 1.0, 4.6)), 2, 220)) * 1e8; // shares
      const marketCap = (shares * price) / 1e8;
      const floatCap = marketCap * randRange(rng, 0.35, 1);

      const volume = v[HISTORY_DAYS - 1];
      const amount = (volume * price) / 1e8;
      const turnover = (v[HISTORY_DAYS - 1] / shares) * 100;

      // volatility (20d, annualised)
      let sum = 0;
      let sumSq = 0;
      for (let d = HISTORY_DAYS - 20; d < HISTORY_DAYS; d++) {
        const rr = Math.log(c[d] / c[d - 1]);
        sum += rr;
        sumSq += rr * rr;
      }
      const mean = sum / 20;
      const vol20 = Math.sqrt(Math.max(1e-6, sumSq / 20 - mean * mean)) * Math.sqrt(252) * 100;

      // position inside the cluster
      const rDir = Math.cbrt(rng());
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      const rr = clusterR * rDir;
      const px = anchor[0] + Math.sin(phi) * Math.cos(theta) * rr;
      const py = anchor[1] + (Math.cos(phi) * rr + (rng() - 0.5) * 1.2) * 0.78;
      const pz = anchor[2] + Math.sin(phi) * Math.sin(theta) * rr;

      const size = clamp(0.48 + Math.log10(marketCap / 8 + 1) * 0.62, 0.45, 2.6);
      const activity = clamp(0.45 + Math.log10(amount + 1) * 0.4, 0.4, 1.8);

      const spark: number[] = [];
      for (let d = HISTORY_DAYS - 40; d < HISTORY_DAYS; d++) spark.push(c[d]);

      const codePrefix = rng() > 0.62 ? '60' : rng() > 0.45 ? '00' : '30';
      const code = codePrefix + String(1000 + Math.floor(rng() * 8999)).slice(0, 4);

      const stock: Stock = {
        id: id++,
        code,
        name: makeName(rng, sector, used),
        sectorKey: sector.key,
        sectorName: sector.name,
        price,
        prevClose,
        pct,
        open: o[HISTORY_DAYS - 1],
        high: h[HISTORY_DAYS - 1],
        low: l[HISTORY_DAYS - 1],
        volume,
        amount,
        marketCap,
        turnover,
        floatCap,
        vol20,
        beta,
        hist: { o, h, l, c, v },
        spark,
        pos: [px, py, pz],
        size,
        activity,
        color: pctToRgb(pct),
      };
      stocks.push(stock);
    }
  });

  // inject a handful of limit-up / limit-down prints on the latest bar
  const sorted = [...stocks].sort((a, b) => b.amount - a.amount).slice(0, 900);
  for (let i = 0; i < 18; i++) {
    const s = sorted[Math.floor(rng() * sorted.length)];
    s.pct = 9.8 + rng() * 0.2;
    s.price = s.prevClose * (1 + s.pct / 100);
    s.color = pctToRgb(s.pct);
  }
  for (let i = 0; i < 4; i++) {
    const s = sorted[Math.floor(rng() * sorted.length)];
    s.pct = -9.9 - rng() * 0.1;
    s.price = s.prevClose * (1 + s.pct / 100);
    s.color = pctToRgb(s.pct);
  }

  /* ------------------------------ stats ---------------------------------- */
  let advancers = 0;
  let decliners = 0;
  let flat = 0;
  let limitUp = 0;
  let limitDown = 0;
  let totalAmount = 0;
  let totalCap = 0;
  const pcts: number[] = [];
  for (const s of stocks) {
    if (s.pct > 0.05) advancers++;
    else if (s.pct < -0.05) decliners++;
    else flat++;
    if (s.pct > 9.7) limitUp++;
    if (s.pct < -9.7) limitDown++;
    totalAmount += s.amount;
    totalCap += s.marketCap;
    pcts.push(s.pct);
  }
  pcts.sort((a, b) => a - b);
  const medianPct = pcts[Math.floor(pcts.length / 2)];

  const sectors: SectorStat[] = SECTORS.map((def, sIdx) => {
    const list = stocks.filter((s) => s.sectorKey === def.key);
    let wSum = 0;
    let cap = 0;
    let amt = 0;
    for (const s of list) {
      wSum += s.pct * s.marketCap;
      cap += s.marketCap;
      amt += s.amount;
    }
    const avgPct = cap > 0 ? wSum / cap : 0;
    const leaders = [...list].sort((a, b) => b.pct - a.pct).slice(0, 5);
    const anchorBase = fibonacciSphere(sIdx, SECTORS.length, UNIVERSE_RADIUS);
    return {
      key: def.key,
      name: def.name,
      en: def.en,
      tone: def.tone,
      count: list.length,
      avgPct,
      amount: amt,
      leader: leaders[0],
      leaders,
      strength: clamp(50 + avgPct * 9 + (amt / 600) * 6, 1, 99),
      anchor: [anchorBase[0], anchorBase[1] + def.lift * 5.5, anchorBase[2]],
    };
  });

  const stats: MarketStats = {
    total: stocks.length,
    advancers,
    decliners,
    flat,
    limitUp,
    limitDown,
    totalAmount,
    totalCap,
    indexPct: stocks.reduce((acc, s) => acc + s.pct * s.marketCap, 0) / totalCap,
    medianPct,
    breadth: advancers / stocks.length,
  };

  return {
    stocks,
    sectors,
    stats,
    correlations: CORRELATION,
    seeded: true,
    generatedAt: new Date().toISOString(),
  };
}

export const SESSION_DATES: string[] = (() => {
  const out: string[] = [];
  const d = new Date(2026, 11, 11);
  // walk back over ~180 weekdays
  while (out.length < HISTORY_DAYS) {
    const day = d.getDay();
    if (day !== 0 && day !== 6) out.unshift(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() - 1);
  }
  return out;
})();
