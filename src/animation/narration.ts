import type { Stock } from '../data/market';
import type { AnalysisReport, Bias, FeatureDim } from '../data/analyzer';
import { formatAmount, lastValid, pctText, rsi, sma } from '../data/indicators';

/**
 * Movie subject = the stock currently locked in the workspace plus its AI
 * analysis report (if one has been generated). The director uses this to turn
 * generic demo captions into stock-specific narration.
 */
export interface MovieSubject {
  stock: Stock;
  report: AnalysisReport | null;
}

export interface Narration {
  intro: string;
  universe: string;
  universe2: string;
  sector: string;
  lock: string;
  kline: string;
  depth: string;
  xray: string;
  scanner1: string;
  scanner2: string;
  scanner3: string;
  timeline1: string;
  timeline2: string;
  event1: string;
  event2: string;
  final: string;
  /** 9 lines for the 60s extended cut: 3.4 / 12.4 / 16.6 / 19.8 / 24.6 / 25.6 / 28.2 / 29.3 / 30.4 */
  extras: string[];
}

const BIAS_SHORT: Record<Bias, string> = {
  BULLISH: '偏多',
  NEUTRAL: '中性',
  BEARISH: '偏空',
};

function clip(text: string, max = 34): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function pickDims(dims: FeatureDim[]): { strong: FeatureDim; weak: FeatureDim } {
  const strong = dims.reduce((a, b) => (b.score > a.score ? b : a), dims[0]);
  const weak = dims.reduce((a, b) => (b.score < a.score ? b : a), dims[0]);
  return { strong, weak };
}

export function buildNarration({ stock, report }: MovieSubject): Narration {
  const name = stock.name;
  const code = stock.code;
  const price = stock.price.toFixed(2);
  const pct = pctText(stock.pct);
  const bars = stock.hist.c.length;
  const amountText = stock.amount > 0 ? formatAmount(stock.amount) : '—';
  const turnoverText = Number.isFinite(stock.turnover) && stock.turnover > 0 ? `换手 ${stock.turnover.toFixed(1)}%` : '';
  const volText = Number.isFinite(stock.vol20) ? `年化波动 ${stock.vol20.toFixed(0)}%` : '波动率 —';

  const closes = Array.from(stock.hist.c);
  const ma20 = closes.length >= 20 ? lastValid(sma(closes, 20)) : NaN;
  const r14 = closes.length >= 15 ? lastValid(rsi(closes, 14)) : NaN;
  const maText = Number.isFinite(ma20) ? `MA20 ${ma20.toFixed(2)}` : 'MA20 —';
  const rsiText = Number.isFinite(r14) ? `RSI ${r14.toFixed(1)}` : 'RSI —';

  if (!report) {
    const sectorText = stock.id === -1 ? '外部行情数据' : `行业 ${stock.sectorName}`;
    const metaBits = [amountText !== '—' ? `成交额 ${amountText}` : '', turnoverText].filter(Boolean).join(' · ');
    return {
      intro: `${name} ${code} · ${price} · ${pct}`,
      universe: `2800 只股票 · 12 个行业 · 本次锁定 ${name}`,
      universe2: metaBits ? `${sectorText} · ${metaBits}` : `${sectorText} · ${volText}`,
      sector: `${name} 的 ${bars} 根 K 线已就位 · 正在校准相对位置`,
      lock: `锁定 ${name} ${code} · 最新 ${price} ${pct}`,
      kline: `每一根 K 线 · ${name} 的 ${bars} 根时间切片`,
      depth: `${maText} · ${rsiText} · ${volText}`,
      xray: '均线 / MACD / RSI / 筹码分布，同屏折叠',
      scanner1: `${name} 最新 ${price} · ${pct} · 成交额 ${amountText}`,
      scanner2: '尚未生成六维报告 · 支撑与压力位待计算',
      scanner3: '在 K 线维度点击「运行 AI 综合分析」生成结论',
      timeline1: `样本窗口 ${bars} 根 K 线 · ${sectorText}`,
      timeline2: `${name} 的价格轨迹，正在逐根重放`,
      event1: `事件冲击如何传导至 ${name} · 需结合量能观察`,
      event2: `宏观 → 行业 → 产业链 → ${name}`,
      final: '尚未生成 AI 报告 · 当前仅展示行情结构',
      extras: [
        `${sectorText} · ${bars} 根 K 线`,
        `最新价 ${price} · 当日 ${pct}`,
        metaBits || volText,
        `${maText} · ${rsiText} · ${volText}`,
        `行业 / 板块：${stock.sectorName}`,
        stock.marketCap > 0 ? `总市值 ${formatAmount(stock.marketCap)}` : `样本窗口 ${bars} 根 K 线`,
        '尚未生成 AI 综合分析报告',
        '在 K 线维度点击「运行 AI 综合分析」生成完整结论',
        '结论仅供研究参考，不构成投资建议',
      ],
    };
  }

  const { strong, weak } = pickDims(report.dims);
  const dimOf = (key: string): FeatureDim => report.dims.find((d) => d.key === key) ?? strong;
  const momentum = dimOf('momentum');
  const volume = dimOf('volume');
  const volatility = dimOf('volatility');
  const position = dimOf('position');
  const m = report.metrics;
  const lv = report.levels;
  const biasShort = BIAS_SHORT[report.bias];
  const engineText = report.engine === 'DEEPSEEK' ? `DeepSeek ${report.model}` : '内置规则引擎';
  const risk0 = report.risks[0] ? clip(report.risks[0], 30) : '暂未发现显著结构性风险';
  const ev0 = report.evidence[0] ? clip(report.evidence[0], 30) : `${name} 收盘 ${price}`;
  const ev1 = report.evidence[1] ? clip(report.evidence[1], 30) : ev0;
  const verdict = clip(report.verdict || report.aiSummary || `${biasShort} · 评分 ${report.score}/100`, 42);

  return {
    intro: `${name} ${code} · ${price} · ${pct}`,
    universe: `2800 只股票 · 12 个行业 · 本次锁定 ${name}`,
    universe2: `${report.sourceLabel} · ${report.periodLabel}线 · 成交额 ${amountText}`,
    sector: `${report.periodLabel}样本 ${report.bars} 根 · 六维模型开始拆解 ${name}`,
    lock: `锁定 ${name} ${code} · 最新 ${price} ${pct}`,
    kline: `每一根 K 线 · ${name} 的 ${report.bars} 根时间切片`,
    depth: `${strong.label} ${strong.value} · ${strong.note}`,
    xray: `RSI ${m.rsi.toFixed(1)} · 量比 ${m.volMult.toFixed(2)}× · 波动率 ${m.vol20.toFixed(0)}%`,
    scanner1: `六维评分 ${report.score}/100 · ${biasShort} · ${engineText}`,
    scanner2: `支撑 ${lv.support} · 压力 ${lv.resistance} · 止损 ${lv.stop}`,
    scanner3: `风险提示：${risk0}`,
    timeline1: `${report.sourceLabel} · ${report.periodLabel}线 · ${report.bars} 根 K 线`,
    timeline2: `${name} 的价格轨迹，正在逐根重放`,
    event1: `关键证据：${ev0}`,
    event2: `最强维度 ${strong.label} ${strong.score} · 最弱 ${weak.label} ${weak.score}`,
    final: `结论 ${biasShort} · 评分 ${report.score}/100 · 仅供参考`,
    extras: [
      `${report.sourceLabel} · ${report.periodLabel}线 · ${report.bars} 根 K 线`,
      `最强维度：${strong.label} ${strong.score}/100 · ${strong.note}`,
      `动量 ${momentum.score} / 量能 ${volume.score} / 波动 ${volatility.score} / 位置 ${position.score}`,
      `止损参考 ${lv.stop} · 支撑 ${lv.support} · 压力 ${lv.resistance}`,
      `关键证据：${ev0}`,
      `关键证据：${ev1}`,
      `风险提示：${risk0}`,
      report.engine === 'DEEPSEEK' ? `${engineText} 参与推理 · 数字本地计算` : '内置规则引擎 · 数字本地计算',
      `AI 结论：${verdict}`,
    ],
  };
}
