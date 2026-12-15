import { useMemo, useState } from 'react';
import { useEngine } from './context';
import { useStore } from '../store/useStore';
import { audio } from '../audio/AudioEngine';
import type { Bias } from '../data/analyzer';
import { BIAS_LABEL } from '../data/analyzer';
import type { StrategyCandidate, StrategyOptResult } from '../data/strategyOpt';

const RING_R = 50;
const RING_C = 2 * Math.PI * RING_R;

function toneOf(v: number): string {
  if (v > 0.0001) return 'up';
  if (v < -0.0001) return 'down';
  return 'flat';
}

function signed(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function ringTone(bias: Bias): string {
  if (bias === 'BULLISH') return 'var(--up)';
  if (bias === 'BEARISH') return 'var(--down)';
  return 'var(--gold)';
}

function buildReasons(cand: StrategyCandidate, tested: number): string[] {
  const m = cand.metrics;
  const out: string[] = [];
  out.push(`在 ${tested} 组候选策略中综合评分第 1`);
  if (m.excess > 0) out.push(`相对买入持有超额 ${signed(m.excess)}`);
  else out.push(`相对买入持有 ${signed(m.excess)}`);
  if (m.sharpe >= 0.8) out.push(`风险调整后收益突出 · Sharpe ${m.sharpe.toFixed(2)}`);
  if (Math.abs(m.maxDrawdown) <= 15) out.push(`回撤控制在 ${Math.abs(m.maxDrawdown).toFixed(1)}%`);
  if (m.winRate >= 50 && m.trades >= 2) out.push(`胜率 ${m.winRate.toFixed(0)}%`);
  if (m.trades <= 12) out.push('交易频率克制，换手成本低');
  return out.slice(0, 5);
}

function chartOf(cand: StrategyCandidate) {
  const pts = cand.points;
  const W = 640;
  const H = 200;
  const PT = 14;
  const PB = 20;
  const PX = 10;
  if (pts.length < 2) return null;

  let min = Infinity;
  let max = -Infinity;
  let minDD = 0;
  for (const p of pts) {
    min = Math.min(min, p.strategy, p.benchmark);
    max = Math.max(max, p.strategy, p.benchmark);
    minDD = Math.min(minDD, p.drawdown);
  }
  if (!isFinite(min) || !isFinite(max)) return null;
  if (max - min < 1e-6) {
    max += 0.01;
    min -= 0.01;
  }
  const pad = (max - min) * 0.08;
  min -= pad;
  max += pad;

  const x = (i: number) => PX + (i / (pts.length - 1)) * (W - PX * 2);
  const y = (v: number) => PT + (1 - (v - min) / (max - min)) * (H - PT - PB);
  const floor = H - PB;

  let line = '';
  let bench = '';
  for (let i = 0; i < pts.length; i++) {
    const sx = x(i).toFixed(1);
    line += `${i ? 'L' : 'M'}${sx},${y(pts[i].strategy).toFixed(1)} `;
    bench += `${i ? 'L' : 'M'}${sx},${y(pts[i].benchmark).toFixed(1)} `;
  }
  const area = `${line}L${x(pts.length - 1).toFixed(1)},${floor} L${x(0).toFixed(1)},${floor} Z`;

  const oneY = y(1);
  const oneVisible = oneY > PT && oneY < floor;
  const grid = [0.25, 0.5, 0.75].map((f) => PT + f * (H - PT - PB));

  const DH = 58;
  const DPT = 6;
  const DPB = 8;
  const dy = (v: number) => DPT + (minDD < -1e-9 ? v / minDD : 0) * (DH - DPT - DPB);
  let ddArea = `M${x(0).toFixed(1)},${DPT}`;
  for (let i = 0; i < pts.length; i++) {
    ddArea += ` L${x(i).toFixed(1)},${dy(pts[i].drawdown).toFixed(1)}`;
  }
  ddArea += ` L${x(pts.length - 1).toFixed(1)},${DPT} Z`;

  const last = pts[pts.length - 1];
  return {
    W,
    H,
    PT,
    PB,
    PX,
    line,
    bench,
    area,
    oneY: oneVisible ? oneY : null,
    grid,
    ddArea,
    DH,
    DPT,
    last,
    minDD,
  };
}

export function StrategyVerdictModal({ result }: { result: StrategyOptResult }) {
  const engine = useEngine();
  const report = useStore((s) => s.analysis);
  const [idx, setIdx] = useState(0);
  const cand = result.ranked[Math.min(idx, result.ranked.length - 1)] ?? result.best;
  const m = cand.metrics;

  const bias: Bias =
    report?.bias ?? (cand.score >= 58 ? 'BULLISH' : cand.score <= 42 ? 'BEARISH' : 'NEUTRAL');
  const biasCls = bias.toLowerCase();
  const ringScore = report?.score ?? cand.score;
  const tone = ringTone(bias);
  const dash = (Math.max(0, Math.min(100, ringScore)) / 100) * RING_C;

  const chart = useMemo(() => chartOf(cand), [cand]);
  const reasons = useMemo(() => buildReasons(cand, result.tested), [cand, result.tested]);

  const liveTrades = cand.trades.slice(-8).reverse();
  const maxSeg = Math.max(
    1,
    ...cand.segments.map((s) => Math.max(Math.abs(s.ret), Math.abs(s.benchmark))),
  );

  const metrics: { k: string; v: string; tone?: string; sub?: string }[] = [
    { k: '总收益', v: signed(m.totalReturn), tone: toneOf(m.totalReturn), sub: '策略净值' },
    { k: '基准收益', v: signed(m.benchmarkReturn), tone: toneOf(m.benchmarkReturn), sub: '买入持有' },
    { k: '超额收益', v: signed(m.excess), tone: toneOf(m.excess), sub: '相对基准' },
    { k: '年化收益', v: signed(m.annual), tone: toneOf(m.annual), sub: '按 252 日年化' },
    { k: '最大回撤', v: `${m.maxDrawdown.toFixed(2)}%`, tone: 'down', sub: '净值峰谷' },
    { k: 'Sharpe', v: m.sharpe.toFixed(2), tone: m.sharpe >= 0.8 ? 'up' : 'flat', sub: '无风险利率 0' },
    { k: 'Calmar', v: m.calmar.toFixed(2), tone: m.calmar >= 0.8 ? 'up' : 'flat', sub: '年化 / 回撤' },
    { k: '胜率', v: `${m.winRate.toFixed(1)}%`, tone: m.winRate >= 50 ? 'up' : 'flat', sub: '盈利交易占比' },
    { k: '盈亏比', v: m.profitFactor.toFixed(2), tone: m.profitFactor >= 1.2 ? 'up' : 'flat', sub: '总盈利 / 总亏损' },
    { k: '交易次数', v: `${m.trades}`, sub: '完整买卖回合' },
    { k: '平均持仓', v: `${m.avgHold.toFixed(1)}`, sub: '根 K 线' },
    { k: '持仓敞口', v: `${m.exposure.toFixed(1)}%`, sub: '在场合计时间' },
  ];

  const close = () => {
    useStore.getState().closeVerdict();
    audio.play('ui');
  };

  const goKline = () => {
    const st = useStore.getState();
    st.closeVerdict();
    st.selectStock(result.stock, { keepAnalysis: true });
    engine.stage.showStock(result.stock);
    st.setScene('kline');
    audio.play('ui');
  };

  const replay = () => {
    const st = useStore.getState();
    st.closeVerdict();
    st.selectStock(result.stock, { keepAnalysis: true });
    engine.director.play(st.duration);
  };

  const pick = (i: number) => {
    if (i === idx) return;
    setIdx(i);
    audio.play('tick');
  };

  const extraTag = cand.openPosition ? '期末持仓中' : '期末空仓';

  return (
    <div
      className="vd-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="vd-scan" aria-hidden />
      <section className={`vd-panel ${biasCls}`} role="dialog" aria-modal="true" aria-label="AI 策略回测最优结论">
        <i className="vd-corner tl" aria-hidden />
        <i className="vd-corner tr" aria-hidden />
        <i className="vd-corner bl" aria-hidden />
        <i className="vd-corner br" aria-hidden />

        <header className="vd-head">
          <div className="vd-head-id">
            <span className="vd-kicker">AI BACKTEST VERDICT · 最优策略结算报告</span>
            <div className="vd-title-row">
              <h2>{result.name}</h2>
              <span className="vd-code">{result.code}</span>
              <span className={`vd-price ${toneOf(result.pct)}`}>{result.price.toFixed(2)}</span>
              <span className={`vd-pct ${toneOf(result.pct)}`}>{signed(result.pct)}</span>
            </div>
            <div className="vd-chips">
              <span>{result.sourceLabel}</span>
              <span>{result.periodLabel}线 · {result.bars} bars</span>
              <span>次日开盘成交</span>
              <span>双边费率 0.08%</span>
              <span>无未来函数</span>
              <span>{result.tested} 组参数寻优</span>
            </div>
          </div>
          <button className="vd-close" onClick={close} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="vd-body">
          {/* hero: score + best strategy */}
          <div className="vd-hero">
            <div className="vd-verdict">
              <div className="vd-ring-wrap">
                <svg className="vd-ring" viewBox="0 0 120 120" aria-hidden>
                  <circle className="vd-ring-track" cx="60" cy="60" r={RING_R} />
                  <circle
                    className="vd-ring-arc"
                    cx="60"
                    cy="60"
                    r={RING_R}
                    style={{ stroke: tone, strokeDasharray: `${dash} ${RING_C - dash}` }}
                  />
                </svg>
                <div className="vd-ring-label">
                  <b style={{ color: tone }}>{ringScore}</b>
                  <span>/ 100</span>
                  <i>{report ? 'AI 综合评分' : '策略评分'}</i>
                </div>
              </div>
              <div className="vd-verdict-text">
                <div className="vd-bias-row">
                  <span className={`vd-badge ${biasCls}`}>{BIAS_LABEL[bias]}</span>
                  <span className="vd-verdict-meta">
                    {report ? `${report.engine === 'DEEPSEEK' ? 'DEEPSEEK' : 'LOCAL'} · ${report.model}` : '本地回测引擎 · 规则计算'}
                  </span>
                </div>
                <p className="vd-quote">
                  {report?.verdict ??
                    `本地回测完成：${cand.name} 在 ${result.tested} 组参数中综合评分第一，区间收益 ${signed(m.totalReturn)}，同期基准 ${signed(m.benchmarkReturn)}。`}
                </p>
                {report?.aiSummary && <p className="vd-ai">{report.aiSummary}</p>}
              </div>
            </div>

            <div className="vd-best">
              <div className="vd-best-top">
                <span className="vd-block-label">最优策略 · BEST STRATEGY</span>
                <span className="vd-best-score">综合评分 <b>{cand.score}</b></span>
              </div>
              <div className="vd-best-name">
                <span className="vd-best-family">{cand.familyEn}</span>
                <b>{cand.name}</b>
              </div>
              <p className="vd-best-desc">{cand.desc}</p>
              <div className="vd-params">
                {cand.params.map((p) => (
                  <span key={p.k}>
                    {p.k} <b>{p.v}</b>
                  </span>
                ))}
                <span className={cand.openPosition ? 'on' : ''}>{extraTag}</span>
              </div>
              <div className="vd-reasons">
                <span className="vd-block-label">为什么是最优 · WHY</span>
                <ul>
                  {reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* metrics grid */}
          <div className="vd-metrics">
            {metrics.map((x) => (
              <div className="vd-metric" key={x.k}>
                <span>{x.k}</span>
                <b className={x.tone ?? ''}>{x.v}</b>
                {x.sub && <i>{x.sub}</i>}
              </div>
            ))}
          </div>

          {/* chart + ranking */}
          <div className="vd-mid">
            <div className="vd-chart-card">
              <div className="vd-card-head">
                <span className="vd-block-label">净值曲线 · EQUITY CURVE</span>
                <div className="vd-legend">
                  <span><i className="dot strat" />策略净值</span>
                  <span><i className="dot bench" />买入持有</span>
                  <span><i className="dot dd" />回撤</span>
                </div>
              </div>
              {chart && (
                <div className="vd-chart-wrap">
                  <svg key={cand.id} className="vd-chart" viewBox={`0 0 ${chart.W} ${chart.H}`} role="img" aria-label="策略净值与基准对比">
                    <defs>
                      <linearGradient id="vd-area" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="rgba(0, 229, 255, 0.34)" />
                        <stop offset="100%" stopColor="rgba(0, 229, 255, 0)" />
                      </linearGradient>
                      <linearGradient id="vd-dd-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="rgba(255, 48, 79, 0.05)" />
                        <stop offset="100%" stopColor="rgba(255, 48, 79, 0.42)" />
                      </linearGradient>
                      <filter id="vd-glow" x="-20%" y="-40%" width="140%" height="180%">
                        <feGaussianBlur stdDeviation="3.2" result="b" />
                        <feMerge>
                          <feMergeNode in="b" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>
                    {chart.grid.map((gy) => (
                      <line key={gy} className="vd-grid" x1={chart.PX} x2={chart.W - chart.PX} y1={gy} y2={gy} />
                    ))}
                    {chart.oneY !== null && (
                      <line className="vd-one" x1={chart.PX} x2={chart.W - chart.PX} y1={chart.oneY} y2={chart.oneY} />
                    )}
                    <path className="vd-area" d={chart.area} fill="url(#vd-area)" />
                    <path className="vd-bench" d={chart.bench} pathLength={1} />
                    <path className="vd-line" d={chart.line} pathLength={1} filter="url(#vd-glow)" />
                    <circle
                      className="vd-dot"
                      cx={chart.W - chart.PX}
                      cy={chart.line ? chart.line.trim().split('L').slice(-1)[0].split(',')[1] : 0}
                      r={3.4}
                    />
                  </svg>
                  <div className="vd-chart-axis">
                    <span>起点 ×1.000</span>
                    <span className="strat">策略 ×{chart.last.strategy.toFixed(3)}</span>
                    <span className="bench">基准 ×{chart.last.benchmark.toFixed(3)}</span>
                    <span>第 {chart.last.i} 根</span>
                  </div>
                  <div className="vd-dd">
                    <div className="vd-dd-head">
                      <span className="vd-block-label">回撤水下图 · UNDERWATER</span>
                      <b>最大回撤 {m.maxDrawdown.toFixed(2)}%</b>
                    </div>
                    <svg className="vd-dd-svg" viewBox={`0 0 ${chart.W} ${chart.DH}`} preserveAspectRatio="none" aria-hidden>
                      <path d={chart.ddArea} fill="url(#vd-dd-fill)" />
                    </svg>
                  </div>
                </div>
              )}
            </div>

            <div className="vd-rank-card">
              <div className="vd-card-head">
                <span className="vd-block-label">候选策略排行 · RANKING</span>
                <span className="vd-rank-count">TOP {result.ranked.length} / {result.tested}</span>
              </div>
              <div className="vd-rank-list">
                {result.ranked.map((c, i) => (
                  <button
                    key={c.id}
                    className={`vd-rank-row ${i === idx ? 'active' : ''}`}
                    onClick={() => pick(i)}
                    onMouseEnter={() => audio.play('hover')}
                  >
                    <span className="vd-rank-no">{String(i + 1).padStart(2, '0')}</span>
                    <span className="vd-rank-main">
                      <span className="vd-rank-name">
                        <b>{c.name}</b>
                        <i>{c.familyEn}</i>
                      </span>
                      <span className="vd-rank-bar">
                        <i style={{ width: `${c.score}%` }} />
                      </span>
                      <span className="vd-rank-meta">
                        <span className={toneOf(c.metrics.totalReturn)}>{signed(c.metrics.totalReturn)}</span>
                        <span>回撤 {c.metrics.maxDrawdown.toFixed(1)}%</span>
                        <span>Sharpe {c.metrics.sharpe.toFixed(2)}</span>
                      </span>
                    </span>
                    <span className="vd-rank-score">{c.score}</span>
                  </button>
                ))}
              </div>
              <div className="vd-seg">
                <span className="vd-block-label">分段收益 · SEGMENTS</span>
                {cand.segments.map((s) => (
                  <div className="vd-seg-row" key={s.label}>
                    <span className="vd-seg-label">{s.label}</span>
                    <span className="vd-seg-bars">
                      <i
                        className={toneOf(s.ret)}
                        style={{ width: `${Math.max(2, (Math.abs(s.ret) / maxSeg) * 100)}%` }}
                      />
                      <em
                        className="bench"
                        style={{ width: `${Math.max(1, (Math.abs(s.benchmark) / maxSeg) * 100)}%` }}
                      />
                    </span>
                    <span className={`vd-seg-val ${toneOf(s.ret)}`}>{signed(s.ret)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* trades + AI fusion */}
          <div className="vd-bottom">
            <div className="vd-trades-card">
              <div className="vd-card-head">
                <span className="vd-block-label">交易明细 · TRADES</span>
                <span className="vd-rank-count">最近 {liveTrades.length} / {cand.trades.length} 笔</span>
              </div>
              {liveTrades.length ? (
                <div className="vd-table-wrap">
                  <table className="vd-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>入场</th>
                        <th>出场</th>
                        <th>持有</th>
                        <th>收益</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveTrades.map((t, i) => (
                        <tr key={`${t.entryIdx}-${t.exitIdx}-${i}`}>
                          <td className="mono">{String(cand.trades.length - i).padStart(2, '0')}</td>
                          <td>
                            第 {t.entryIdx} 根 <span className="mono">@ {t.entry.toFixed(2)}</span>
                          </td>
                          <td>
                            第 {t.exitIdx} 根 <span className="mono">@ {t.exit.toFixed(2)}</span>
                            {t.open && <em className="vd-open-tag">持仓中</em>}
                          </td>
                          <td className="mono">{t.bars} 根</td>
                          <td className={`mono ${toneOf(t.ret)}`}>{signed(t.ret)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="vd-empty">当前参数未触发交易信号</p>
              )}
            </div>

            <div className="vd-ai-card">
              <div className="vd-card-head">
                <span className="vd-block-label">AI 分析融合 · FUSION</span>
                {report && (
                  <span className="vd-rank-count">{report.engine === 'DEEPSEEK' ? 'DEEPSEEK' : 'LOCAL'} · {report.model}</span>
                )}
              </div>
              {report ? (
                <>
                  <div className="vd-dims">
                    {report.dims.map((d) => (
                      <div className="vd-dim" key={d.key}>
                        <div className="vd-dim-top">
                          <span>{d.label}</span>
                          <b className={d.tone}>{d.score.toFixed(0)}</b>
                        </div>
                        <div className="vd-dim-bar">
                          <i className={d.tone} style={{ width: `${Math.max(2, d.score)}%` }} />
                        </div>
                        <div className="vd-dim-meta">
                          <span>{d.value}</span>
                          <span>权重 {(d.weight * 100).toFixed(0)}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="vd-levels">
                    <div><span>压力</span><b className="up">{report.levels.resistance.toFixed(2)}</b></div>
                    <div><span>支撑</span><b className="down">{report.levels.support.toFixed(2)}</b></div>
                    <div><span>枢轴</span><b className="flat">{report.levels.pivot.toFixed(2)}</b></div>
                    <div><span>止损</span><b className="down">{report.levels.stop.toFixed(2)}</b></div>
                  </div>
                  <div className="vd-lists">
                    <div>
                      <span className="vd-block-label">证据链 · EVIDENCE</span>
                      <ul>
                        {report.evidence.slice(0, 4).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <span className="vd-block-label">风险提示 · RISK</span>
                      <ul className="risk">
                        {report.risks.slice(0, 4).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              ) : (
                <div className="vd-no-report">
                  <b>尚未生成 AI 报告</b>
                  <p>当前结论来自本地回测引擎，对 {result.bars} 根 K 线做了 {result.tested} 组参数寻优。前往 K 线维度即可一键生成 DeepSeek / 本地六维分析报告。</p>
                </div>
              )}
            </div>
          </div>

          <footer className="vd-foot">
            <div className="vd-disclaimer">
              <span>回测基于历史 K 线本地计算 · 信号收盘确认 / 次日开盘成交 · 含双边 0.08% 费率 · 不含滑点与停牌 · 历史不代表未来，仅供研究演示，不构成任何投资建议。</span>
              <span className="vd-stamp">{result.generatedAt}</span>
            </div>
            <div className="vd-actions">
              <button className="btn ghost" onClick={close}>关闭 Esc</button>
              <button className="btn" onClick={replay}>▶ 再放一次电影</button>
              <button className="btn primary" onClick={goKline}>
                {report ? '进入 K 线 · 查看 AI 报告' : '前往 K 线 · 生成 AI 报告'}
              </button>
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
}
