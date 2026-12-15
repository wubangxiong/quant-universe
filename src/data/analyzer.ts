/**
 * Multi-factor analysis pipeline.
 *
 * 1. validate the loaded K-line window
 * 2. derive technical indicators from the real OHLCV arrays
 * 3. score six weighted dimensions (trend / momentum / volume / volatility /
 *    position / structure)
 * 4. optional DeepSeek reasoning over the computed features
 * 5. merge everything into a single report
 *
 * Numbers always come from the local calculation. DeepSeek only narrates them,
 * and the report is always labelled as AI-generated research, never advice.
 */

import { avgVolume, boll, lastValid, macd, rsi, sma, volatility } from './indicators';
import { chatDeepSeek } from './deepseek';
import type { Stock } from './market';

export type Bias = 'BULLISH' | 'NEUTRAL' | 'BEARISH';
export type ScoreTone = 'up' | 'down' | 'flat';

export const ANALYSIS_STEPS = ['数据校验', '指标计算', '多维打分', 'AI 推理', '报告合成'];

export const ANALYSIS_STEP_DETAIL = [
  '确认 K 线窗口与字段完整性',
  'MA / RSI / MACD / BOLL / 量能 / 波动率',
  '趋势 · 动量 · 量能 · 波动 · 位置 · 形态',
  'DeepSeek 或内置规则引擎推理',
  '合并证据链并生成结构化结论',
];

export const BIAS_LABEL: Record<Bias, string> = {
  BULLISH: '偏多 · BULLISH',
  NEUTRAL: '中性 · NEUTRAL',
  BEARISH: '偏空 · BEARISH',
};

export interface FeatureDim {
  key: string;
  label: string;
  en: string;
  value: string;
  score: number;
  weight: number;
  tone: ScoreTone;
  note: string;
}

export interface PriceLevels {
  support: number;
  resistance: number;
  stop: number;
  pivot: number;
}

export interface AnalysisMetrics {
  ma5: number;
  ma20: number;
  ma60: number;
  rsi: number;
  macdHist: number;
  dif: number;
  dea: number;
  volMult: number;
  vol20: number;
  bollPos: number;
  rangePos: number;
  ma20GapPct: number;
}

export interface FeaturePack {
  dims: FeatureDim[];
  score: number;
  bias: Bias;
  evidence: string[];
  risks: string[];
  levels: PriceLevels;
  metrics: AnalysisMetrics;
}

export interface AnalysisReport {
  name: string;
  code: string;
  price: number;
  pct: number;
  bars: number;
  sourceLabel: string;
  periodLabel: string;
  requirement: string;
  score: number;
  bias: Bias;
  dims: FeatureDim[];
  evidence: string[];
  risks: string[];
  levels: PriceLevels;
  metrics: AnalysisMetrics;
  verdict: string;
  engine: 'DEEPSEEK' | 'LOCAL';
  model: string;
  aiSummary: string;
  aiError: string;
  generatedAt: string;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

function toneOfScore(score: number): ScoreTone {
  if (score >= 60) return 'up';
  if (score <= 40) return 'down';
  return 'flat';
}

function fixed(v: number, digits = 2): string {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

/** Derive every indicator the analysis needs from the stock's own bars. */
export function buildFeaturePack(stock: Stock): FeaturePack {
  const closes = Array.from(stock.hist.c);
  const highs = Array.from(stock.hist.h);
  const lows = Array.from(stock.hist.l);
  const volumes = Array.from(stock.hist.v);
  const n = closes.length;

  const ma5 = lastValid(sma(closes, 5));
  const ma20 = lastValid(sma(closes, 20));
  const ma60 = lastValid(sma(closes, 60));
  const r = lastValid(rsi(closes, 14));
  const m = macd(closes);
  const hist = Number.isFinite(m.hist[n - 1]) ? m.hist[n - 1] : 0;
  const dif = Number.isFinite(m.dif[n - 1]) ? m.dif[n - 1] : 0;
  const dea = Number.isFinite(m.dea[n - 1]) ? m.dea[n - 1] : 0;
  const b = boll(closes, 20, 2);
  const upper = lastValid(b.upper);
  const lower = lastValid(b.lower);
  const vol20 = volatility(closes, 20);
  const volMult = stock.volume / Math.max(1, avgVolume(volumes, 20));

  const lookback = Math.min(120, n);
  let hi = -Infinity;
  let lo = Infinity;
  for (let i = n - lookback; i < n; i++) {
    if (highs[i] > hi) hi = highs[i];
    if (lows[i] < lo) lo = lows[i];
  }
  const rangePos = hi > lo ? (stock.price - lo) / (hi - lo) : 0.5;
  const bollPos = upper > lower ? (stock.price - lower) / (upper - lower) : 0.5;
  const ma20GapPct = ma20 > 0 ? (stock.price / ma20 - 1) * 100 : 0;

  /* ---------------- dimension 1 · trend ---------------- */
  let trend = 50;
  trend += stock.price > ma20 ? 16 : -16;
  trend += ma5 > ma20 ? 14 : -14;
  trend += ma20 > ma60 ? 14 : -14;
  trend += stock.price > ma60 ? 6 : -6;
  trend = clamp100(trend);
  const trendNote =
    stock.price > ma20 && ma5 > ma20 && ma20 > ma60
      ? '均线多头排列'
      : stock.price > ma20
        ? '站上 MA20，趋势待确认'
        : '均线压制，趋势偏弱';

  /* ---------------- dimension 2 · momentum ---------------- */
  let momentum = r;
  momentum += hist > 0 ? 8 : -8;
  momentum += dif > dea ? 4 : -4;
  momentum = clamp100(momentum);
  const momentumNote =
    r > 70 ? '动量强但进入超买区' : r < 30 ? '动量弱，接近超卖' : '动量处于中性区间';

  /* ---------------- dimension 3 · volume ---------------- */
  let volumeScore = clamp100(volMult * 40);
  if (stock.pct < 0) volumeScore = 100 - volumeScore;
  volumeScore = clamp100(volumeScore);
  const volumeNote =
    volMult >= 1.8 ? '显著放量' : volMult >= 1.15 ? '温和放量' : volMult < 0.8 ? '明显缩量' : '量能平稳';

  /* ---------------- dimension 4 · volatility ---------------- */
  const volScore = clamp100(100 - Math.abs(vol20 - 32) * 2.1);
  const volNote =
    vol20 > 55 ? '波动率偏高，回撤风险大' : vol20 < 18 ? '波动率偏低，弹性有限' : '波动率处在合理区间';

  /* ---------------- dimension 5 · position ---------------- */
  let posScore = clamp100(rangePos * 100);
  if (rangePos > 0.92) posScore = Math.min(posScore, 78);
  if (rangePos < 0.12) posScore = Math.min(posScore, 32);
  const posNote =
    rangePos > 0.92
      ? '接近 120 日区间高位'
      : rangePos < 0.12
        ? '处于 120 日区间低位'
        : '位于区间中段';

  /* ---------------- dimension 6 · structure ---------------- */
  let structure = bollPos * 100;
  if (bollPos > 0.95) structure -= 18;
  if (bollPos < 0.08) structure -= 12;
  if (hist > 0) structure += 5;
  structure = clamp100(structure);
  const structureNote =
    bollPos > 0.95
      ? '贴近布林上轨，短线过热'
      : bollPos < 0.08
        ? '贴近布林下轨，弱势寻底'
        : '布林通道内运行';

  const dims: FeatureDim[] = [
    {
      key: 'trend',
      label: '趋势结构',
      en: 'TREND',
      value: `MA20 ${fixed(ma20)}`,
      score: trend,
      weight: 0.24,
      tone: toneOfScore(trend),
      note: trendNote,
    },
    {
      key: 'momentum',
      label: '动量指标',
      en: 'MOMENTUM',
      value: `RSI ${fixed(r, 1)}`,
      score: momentum,
      weight: 0.22,
      tone: toneOfScore(momentum),
      note: momentumNote,
    },
    {
      key: 'volume',
      label: '量能异动',
      en: 'VOLUME',
      value: `量比 ${fixed(volMult)}×`,
      score: volumeScore,
      weight: 0.16,
      tone: toneOfScore(volumeScore),
      note: volumeNote,
    },
    {
      key: 'volatility',
      label: '波动率',
      en: 'VOLATILITY',
      value: `${fixed(vol20, 0)}%`,
      score: volScore,
      weight: 0.12,
      tone: toneOfScore(volScore),
      note: volNote,
    },
    {
      key: 'position',
      label: '区间位置',
      en: 'POSITION',
      value: `${fixed(rangePos * 100, 0)}%`,
      score: posScore,
      weight: 0.14,
      tone: toneOfScore(posScore),
      note: posNote,
    },
    {
      key: 'structure',
      label: 'K线形态',
      en: 'STRUCTURE',
      value: `BOLL ${fixed(bollPos * 100, 0)}%`,
      score: structure,
      weight: 0.12,
      tone: toneOfScore(structure),
      note: structureNote,
    },
  ];

  const score = Math.round(dims.reduce((sum, d) => sum + d.score * d.weight, 0));

  let bias: Bias = score >= 62 ? 'BULLISH' : score <= 40 ? 'BEARISH' : 'NEUTRAL';
  if (stock.price < ma20 && hist < 0 && r < 45) bias = 'BEARISH';

  const evidence = [
    `收盘 ${fixed(stock.price)} ${stock.price >= ma20 ? '站上' : '跌破'} MA20 ${fixed(ma20)}，偏离 ${fixed(ma20GapPct, 1)}%`,
    `MA5 ${fixed(ma5)} / MA20 ${fixed(ma20)} / MA60 ${fixed(ma60)} · ${trendNote}`,
    `RSI14 ${fixed(r, 1)} · MACD 柱 ${fixed(hist, 3)} · DIF ${fixed(dif, 2)} / DEA ${fixed(dea, 2)}`,
    `量比 ${fixed(volMult)}× · ${volumeNote} · 年化波动 ${fixed(vol20, 0)}%`,
    `120 日区间位置 ${fixed(rangePos * 100, 0)}% · 布林通道位置 ${fixed(bollPos * 100, 0)}%`,
  ];

  const risks: string[] = [];
  if (vol20 > 55) risks.push('年化波动率偏高，需严格控制仓位与回撤');
  if (r > 75) risks.push('RSI 进入超买区，短线存在回调压力');
  if (rangePos > 0.9) risks.push('价格接近区间高位，追高的风险收益比下降');
  if (volMult < 0.8) risks.push('量能不足，趋势突破的有效性待确认');
  if (stock.price < ma20) risks.push('收盘价位于 MA20 下方，趋势结构偏弱');
  if (stock.marketCap > 0 && stock.marketCap < 50) risks.push('市值偏小，流动性与波动风险较高');
  if (!risks.length) risks.push('暂未发现显著结构性风险，仍需预设止损与仓位上限');

  const supportBase = ma20 > 0 && ma20 < stock.price ? ma20 : lo + (hi - lo) * 0.32;
  const support = Math.min(supportBase, stock.price * 0.995) || stock.price * 0.97;
  const resistance = hi > stock.price ? hi : stock.price * 1.06;
  const levels: PriceLevels = {
    support: Number(support.toFixed(2)),
    resistance: Number(resistance.toFixed(2)),
    stop: Number((support * 0.97).toFixed(2)),
    pivot: Number(((hi + lo + stock.price) / 3).toFixed(2)),
  };

  const metrics: AnalysisMetrics = {
    ma5,
    ma20,
    ma60,
    rsi: r,
    macdHist: hist,
    dif,
    dea,
    volMult,
    vol20,
    bollPos,
    rangePos,
    ma20GapPct,
  };

  return { dims, score, bias, evidence, risks, levels, metrics };
}

/* -------------------------------------------------------------------------- */
/* DeepSeek narration                                                         */
/* -------------------------------------------------------------------------- */

interface AiInsight {
  stance: Bias | null;
  verdict: string;
  evidence: string[];
  risks: string[];
  summary: string;
}

const SYSTEM_PROMPT =
  '你是严谨的 A 股量化研究助手。只能基于用户提供的量化数据进行分析，不得编造新闻、财报或基本面信息，' +
  '不得承诺收益。你的输出必须是一个合法的 JSON 对象，不要包含 markdown 代码块或多余文字。';

function buildUserPrompt(stock: Stock, pack: FeaturePack, requirement: string): string {
  const dimText = pack.dims
    .map((d) => `- ${d.label}: ${d.score.toFixed(0)}/100（${d.value}，${d.note}）`)
    .join('\n');
  const m = pack.metrics;
  return [
    `标的：${stock.name}（${stock.code}）`,
    `最新价：${stock.price.toFixed(2)}，当日涨跌：${stock.pct.toFixed(2)}%`,
    `指标：MA5 ${m.ma5.toFixed(2)} / MA20 ${m.ma20.toFixed(2)} / MA60 ${m.ma60.toFixed(2)}；RSI14 ${m.rsi.toFixed(1)}；MACD 柱 ${m.macdHist.toFixed(3)}；量比 ${m.volMult.toFixed(2)}×；年化波动 ${m.vol20.toFixed(0)}%；120 日区间位置 ${(m.rangePos * 100).toFixed(0)}%`,
    `量化综合评分：${pack.score}/100（本地六因子加权，仅供参考）`,
    `分项评分：\n${dimText}`,
    `参考支撑：${pack.levels.support}，压力：${pack.levels.resistance}，止损参考：${pack.levels.stop}`,
    `用户自定义分析要求：${requirement.trim() || '无，按通用多因子框架评估'}`,
    '',
    '请返回如下 JSON：',
    '{"stance":"BULLISH|NEUTRAL|BEARISH","verdict":"一句话结论，不超过60字","evidence":["2-4条关键证据"],"risks":["2-3条主要风险"],"summary":"80字以内的综合解读，需呼应用户的自定义要求"}',
  ].join('\n');
}

function parseInsight(content: string): AiInsight | null {
  const cleaned = content.replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const arr = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
    const stanceRaw = typeof raw.stance === 'string' ? raw.stance.toUpperCase() : '';
    const stance: Bias | null =
      stanceRaw === 'BULLISH' || stanceRaw === 'NEUTRAL' || stanceRaw === 'BEARISH'
        ? (stanceRaw as Bias)
        : null;
    return {
      stance,
      verdict: typeof raw.verdict === 'string' ? raw.verdict.slice(0, 120) : '',
      evidence: arr(raw.evidence),
      risks: arr(raw.risks),
      summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 400) : '',
    };
  } catch {
    return null;
  }
}

function localVerdict(pack: FeaturePack, requirement: string): string {
  const { score, bias, levels } = pack;
  const prefix = requirement.trim() ? '按你的自定义要求，' : '';
  if (bias === 'BULLISH') {
    return `${prefix}综合评分 ${score}，趋势与量能形成共振，短线偏多。关注 ${levels.support.toFixed(2)} 支撑与 ${levels.resistance.toFixed(2)} 压力。`;
  }
  if (bias === 'BEARISH') {
    return `${prefix}综合评分 ${score}，均线压制且动量走弱，短线偏空。反抽 ${levels.resistance.toFixed(2)} 附近承压，跌破 ${levels.support.toFixed(2)} 需防守。`;
  }
  return `${prefix}综合评分 ${score}，多空信号交织，方向待确认。等待突破 ${levels.resistance.toFixed(2)} 或回踩 ${levels.support.toFixed(2)} 后再决策。`;
}

/* -------------------------------------------------------------------------- */
/* Pipeline                                                                   */
/* -------------------------------------------------------------------------- */

export interface RunAnalysisOptions {
  stock: Stock;
  requirement: string;
  apiKey: string;
  model: string;
  sourceLabel: string;
  periodLabel?: string;
  onStep?: (index: number, label: string, detail: string) => void;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function runAnalysis(opts: RunAnalysisOptions): Promise<AnalysisReport> {
  const { stock, requirement, apiKey, model } = opts;
  const bars = stock.hist.c.length;
  const step = async (index: number, detail: string, ms = 380) => {
    opts.onStep?.(index, ANALYSIS_STEPS[index], detail);
    await wait(ms);
  };

  if (bars < 61) throw new Error(`K 线样本仅 ${bars} 根，至少需要 61 根才能进行综合分析`);

  await step(0, `${stock.name} · ${bars} bars · ${opts.sourceLabel}`, 420);

  const pack = buildFeaturePack(stock);
  await step(
    1,
    `MA5 ${pack.metrics.ma5.toFixed(2)} · RSI ${pack.metrics.rsi.toFixed(1)} · 量比 ${pack.metrics.volMult.toFixed(2)}×`,
    460,
  );

  await step(2, `六维加权评分 → ${pack.score} / 100`, 460);

  let engine: 'DEEPSEEK' | 'LOCAL' = 'LOCAL';
  let usedModel = '';
  let aiSummary = '';
  let aiError = '';
  let insight: AiInsight | null = null;

  if (apiKey.trim()) {
    opts.onStep?.(3, ANALYSIS_STEPS[3], `DeepSeek ${model} 推理中…`);
    try {
      const res = await chatDeepSeek({
        apiKey,
        model,
        system: SYSTEM_PROMPT,
        user: buildUserPrompt(stock, pack, requirement),
        json: true,
        timeoutMs: 55000,
      });
      engine = 'DEEPSEEK';
      usedModel = res.model;
      insight = parseInsight(res.content);
      if (insight) {
        aiSummary = insight.summary || insight.verdict;
      } else {
        aiSummary = res.content.slice(0, 360);
      }
      await wait(300);
    } catch (err) {
      aiError = err instanceof Error ? err.message : 'DeepSeek 调用失败';
      await wait(260);
    }
  } else {
    await step(3, '未配置 API Key · 使用内置规则引擎', 480);
  }

  const bias = insight?.stance ?? pack.bias;
  const verdict = insight?.verdict || localVerdict(pack, requirement);

  const evidence = [...pack.evidence];
  if (insight?.evidence.length) {
    for (const line of insight.evidence) {
      if (!evidence.some((e) => e.includes(line.slice(0, 8)))) evidence.push(line);
    }
  }
  const risks = [...pack.risks];
  if (insight?.risks.length) {
    for (const line of insight.risks) {
      if (!risks.some((r) => r.includes(line.slice(0, 8)))) risks.push(line);
    }
  }
  if (aiError) risks.push(`AI 推理未完成，已回退本地规则：${aiError}`);

  await step(4, `结论 ${BIAS_LABEL[bias]} · 评分 ${pack.score}`, 360);

  return {
    name: stock.name,
    code: stock.code,
    price: stock.price,
    pct: stock.pct,
    bars,
    sourceLabel: opts.sourceLabel,
    periodLabel: opts.periodLabel ?? '日',
    requirement: requirement.trim(),
    score: pack.score,
    bias,
    dims: pack.dims,
    evidence,
    risks,
    levels: pack.levels,
    metrics: pack.metrics,
    verdict,
    engine,
    model: usedModel || (engine === 'DEEPSEEK' ? model : '内置规则引擎'),
    aiSummary,
    aiError,
    generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
  };
}
