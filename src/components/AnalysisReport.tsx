import type { AnalysisReport, Bias } from '../data/analyzer';
import { BIAS_LABEL } from '../data/analyzer';

const RING_R = 28;
const RING_C = 2 * Math.PI * RING_R;

function ringTone(bias: Bias): string {
  if (bias === 'BULLISH') return 'var(--up)';
  if (bias === 'BEARISH') return 'var(--down)';
  return 'var(--gold)';
}

function ScoreRing({ score, bias }: { score: number; bias: Bias }) {
  const dash = (Math.max(0, Math.min(100, score)) / 100) * RING_C;
  const tone = ringTone(bias);
  return (
    <div className="rp-ring-wrap">
      <svg className="rp-ring" viewBox="0 0 72 72" aria-hidden>
        <circle className="rp-ring-track" cx="36" cy="36" r={RING_R} />
        <circle
          className="rp-ring-arc"
          cx="36"
          cy="36"
          r={RING_R}
          style={{ stroke: tone, strokeDasharray: `${dash} ${RING_C - dash}` }}
        />
      </svg>
      <div className="rp-ring-label">
        <b style={{ color: tone }}>{score}</b>
        <span>/ 100</span>
      </div>
    </div>
  );
}

export function AnalysisReportCard({ report }: { report: AnalysisReport }) {
  const biasCls = report.bias.toLowerCase();
  const levels = [
    { key: '压力', value: report.levels.resistance, cls: 'up' },
    { key: '支撑', value: report.levels.support, cls: 'down' },
    { key: '枢轴', value: report.levels.pivot, cls: 'flat' },
    { key: '止损', value: report.levels.stop, cls: 'down' },
  ];

  return (
    <div className={`report-card ${biasCls}`}>
      <header className="rp-head">
        <div className="rp-id">
          <b>{report.name}</b>
          <span>
            {report.code} · {report.sourceLabel} · {report.periodLabel}线 · {report.bars} bars
          </span>
        </div>
        <ScoreRing score={report.score} bias={report.bias} />
      </header>

      <div className={`rp-badge ${biasCls}`}>{BIAS_LABEL[report.bias]}</div>
      <p className="rp-verdict">{report.verdict}</p>

      {report.aiSummary && <p className="rp-ai">{report.aiSummary}</p>}
      {report.aiError && <p className="rp-error">{report.aiError}</p>}

      <div className="rp-block-label">六维评分 · FACTOR CONTRIBUTION</div>
      <div className="rp-dims">
        {report.dims.map((d) => (
          <div className="rp-dim" key={d.key}>
            <div className="rp-dim-top">
              <span>{d.label}</span>
              <b className={d.tone}>{d.score.toFixed(0)}</b>
            </div>
            <div className="rp-dim-bar">
              <i className={d.tone} style={{ width: `${Math.max(2, d.score)}%` }} />
            </div>
            <div className="rp-dim-meta">
              <span>{d.value}</span>
              <span>权重 {(d.weight * 100).toFixed(0)}%</span>
            </div>
          </div>
        ))}
      </div>

      <div className="rp-levels">
        {levels.map((l) => (
          <div key={l.key}>
            <span>{l.key}</span>
            <b className={l.cls}>{l.value.toFixed(2)}</b>
          </div>
        ))}
      </div>

      <div className="rp-section">
        <div className="rp-block-label">证据链 · EVIDENCE</div>
        <ul>
          {report.evidence.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

      <div className="rp-section risks">
        <div className="rp-block-label">风险提示 · RISK</div>
        <ul>
          {report.risks.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

      <footer className="rp-foot">
        <div className="rp-meta">
          <span className={report.engine === 'DEEPSEEK' ? 'on' : ''}>{report.engine === 'DEEPSEEK' ? 'DEEPSEEK' : 'LOCAL'}</span>
          <span>{report.model}</span>
          <span>{report.generatedAt}</span>
        </div>
        <div className="rp-disclaimer">AI 生成 · 仅供研究演示 · 不构成任何投资建议</div>
      </footer>
    </div>
  );
}
