/**
 * Multi-condition market screener. Runs on the already-loaded OHLCV history,
 * every stage count is real (derived from the data that survived the previous stage).
 */

import { avgVolume, boll, lastValid, macd, rsi, sma, volatility } from './indicators';
import type { Stock } from './market';

export interface ScreenParams {
  minAmount: number; // 成交额下限，亿元
  minCap: number; // 流通市值下限，亿元
  volMultiplier: number; // 相对 20 日均量倍数
  rsiMin: number;
  rsiMax: number;
  maxVol: number; // 年化波动率上限 %
}

export const DEFAULT_PARAMS: ScreenParams = {
  minAmount: 3.5,
  minCap: 45,
  volMultiplier: 1.45,
  rsiMin: 46,
  rsiMax: 74,
  maxVol: 62,
};

export interface ScreenStage {
  key: string;
  label: string;
  detail: string;
  count: number;
}

export interface ScreenPick {
  stock: Stock;
  score: number;
  reasons: string[];
  ma20: number;
  rsi: number;
  volMult: number;
}

export interface ScreenOutcome {
  stages: ScreenStage[];
  picks: ScreenPick[];
  params: ScreenParams;
  total: number;
}

interface Row {
  stock: Stock;
  ma5: number;
  ma20: number;
  ma60: number;
  rsi: number;
  volMult: number;
  vol20: number;
  hist: number;
  dif: number;
}

export function runScreen(stocks: Stock[], params: ScreenParams = DEFAULT_PARAMS): ScreenOutcome {
  const stages: ScreenStage[] = [];
  const total = stocks.length;
  stages.push({
    key: 'universe',
    label: '全市场样本',
    detail: '沪深 A 股 · 演示数据集',
    count: total,
  });

  // 1. liquidity
  const liq: Row[] = [];
  for (const s of stocks) {
    if (s.amount >= params.minAmount && s.floatCap >= params.minCap) {
      const c = s.hist.c;
      const ma5 = lastValid(sma(c, 5));
      const ma20 = lastValid(sma(c, 20));
      const ma60 = lastValid(sma(c, 60));
      const r = lastValid(rsi(c, 14));
      const volMult = s.volume / Math.max(1, avgVolume(s.hist.v, 20));
      const m = macd(c);
      liq.push({
        stock: s,
        ma5,
        ma20,
        ma60,
        rsi: r,
        volMult,
        vol20: volatility(c, 20),
        hist: m.hist[m.hist.length - 1] || 0,
        dif: m.dif[m.dif.length - 1] || 0,
      });
    }
  }
  stages.push({
    key: 'liquidity',
    label: '流动性筛选',
    detail: `成交额 ≥ ${params.minAmount}亿 · 流通市值 ≥ ${params.minCap}亿`,
    count: liq.length,
  });

  // 2. trend structure
  const trend = liq.filter((r) => r.stock.price > r.ma20 && r.ma5 > r.ma20 && r.ma20 > 0);
  stages.push({
    key: 'trend',
    label: '趋势结构',
    detail: '收盘价 > MA20 且 MA5 上穿 MA20',
    count: trend.length,
  });

  // 3. volume anomaly
  const vol = trend.filter((r) => r.volMult >= params.volMultiplier);
  stages.push({
    key: 'volume',
    label: '量能异动',
    detail: `成交量 ≥ 20 日均量 × ${params.volMultiplier}`,
    count: vol.length,
  });

  // 4. momentum + volatility envelope
  const final = vol.filter(
    (r) => r.rsi >= params.rsiMin && r.rsi <= params.rsiMax && r.vol20 <= params.maxVol,
  );
  stages.push({
    key: 'filter',
    label: '波动率包络',
    detail: `RSI ${params.rsiMin}–${params.rsiMax} · 年化波动率 ≤ ${params.maxVol}%`,
    count: final.length,
  });

  const picks: ScreenPick[] = final
    .map((r) => {
      const trendGap = (r.stock.price / r.ma20 - 1) * 100;
      const score =
        Math.min(40, r.volMult * 14) +
        Math.min(28, trendGap * 3.2) +
        Math.min(20, Math.max(0, (r.rsi - 45) * 0.7)) +
        Math.min(12, Math.max(0, r.vol20 < 40 ? 12 - r.vol20 * 0.2 : 0));
      const reasons: string[] = [
        `量比 ${r.volMult.toFixed(2)}×`,
        `价格高于 MA20 ${trendGap.toFixed(1)}%`,
        `RSI ${r.rsi.toFixed(1)}`,
        `年化波动 ${r.vol20.toFixed(0)}%`,
      ];
      return { stock: r.stock, score, reasons, ma20: r.ma20, rsi: r.rsi, volMult: r.volMult };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  return { stages, picks, params, total };
}
