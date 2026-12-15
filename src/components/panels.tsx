import { useState } from 'react';
import { useEngine } from './context';
import { useStore } from '../store/useStore';
import { getEvent } from '../data/events';
import { getTimeMachine } from '../data/timeMachine';
import { formatAmount, pctText } from '../data/indicators';
import { audio } from '../audio/AudioEngine';
import type { Stock } from '../data/market';
import type { ScreenPick } from '../data/screener';
import { barsToStock } from '../data/importData';
import { QUICK_SYMBOLS, fetchRemoteKline, type Period, type RemoteQuote, type RemoteSource } from '../data/remote';
import { ANALYSIS_STEPS, BIAS_LABEL, runAnalysis } from '../data/analyzer';
import { AnalysisReportCard } from './AnalysisReport';

function toneOf(v: number): string {
  if (v > 0.0001) return 'up';
  if (v < -0.0001) return 'down';
  return 'flat';
}

function signed(v: number): string {
  return (v > 0 ? '+' : '') + v.toFixed(2);
}

function PanelHead({ no, title, en }: { no: string; title: string; en: string }) {
  return (
    <header className="panel-head">
      <span className="ph-no">{no}</span>
      <div className="ph-text">
        <h3>{title}</h3>
        <span>{en}</span>
      </div>
    </header>
  );
}

function Spark({ data, tone }: { data: number[]; tone: string }) {
  if (!data.length) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data
    .map((v, i) => `${(i / Math.max(1, data.length - 1)) * 100},${28 - ((v - min) / span) * 24}`)
    .join(' ');
  return (
    <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden>
      <polyline points={points} fill="none" stroke={tone} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function StockCard({ stock, onOpen }: { stock: Stock; onOpen: () => void }) {
  const tone = toneOf(stock.pct);
  const color = tone === 'up' ? '#FF304F' : tone === 'down' ? '#00E68A' : '#8FB6C9';
  const amplitude = ((stock.high - stock.low) / Math.max(0.01, stock.prevClose)) * 100;
  return (
    <div className={`stock-card ${tone}`}>
      <div className="sc-top">
        <div>
          <div className="sc-name">{stock.name}</div>
          <div className="sc-code">{stock.code} · {stock.sectorName}</div>
        </div>
        <div className="sc-price">
          <strong>{stock.price.toFixed(2)}</strong>
          <span className={tone}>{signed(stock.pct)}%</span>
        </div>
      </div>
      <Spark data={stock.spark} tone={color} />
      <div className="sc-grid">
        <div><span>成交额</span><b>{formatAmount(stock.amount)}</b></div>
        <div><span>换手</span><b>{stock.turnover.toFixed(2)}%</b></div>
        <div><span>流通市值</span><b>{formatAmount(stock.floatCap)}</b></div>
        <div><span>振幅</span><b>{amplitude.toFixed(2)}%</b></div>
        <div><span>20日波动</span><b>{stock.vol20.toFixed(1)}%</b></div>
        <div><span>Beta</span><b>{stock.beta.toFixed(2)}</b></div>
      </div>
      <button className="btn ghost wide" onClick={onOpen}>进入 K 线维度 →</button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 01 · universe                                                       */
/* ------------------------------------------------------------------ */
function UniversePanels() {
  const engine = useEngine();
  const selected = useStore((s) => s.selected);
  const sectorFocus = useStore((s) => s.sectorFocus);
  const focusSector = useStore((s) => s.focusSector);
  const selectStock = useStore((s) => s.selectStock);
  const setScene = useStore((s) => s.setScene);
  const stats = engine.market.stats;

  const open = (stock: Stock) => {
    audio.play('ui');
    selectStock(stock);
    engine.stage.showStock(stock);
    engine.stage.setScene('kline');
    setScene('kline');
  };

  const clickSector = (key: string) => {
    audio.play('hover');
    const next = sectorFocus === key ? null : key;
    focusSector(next);
    engine.stage.focusSector(next);
  };

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="01" title="全市场量化宇宙" en="MARKET UNIVERSE" />
        <div className="market-grid">
          <div className="mg-item"><span>上涨</span><b className="up">{stats.advancers}</b></div>
          <div className="mg-item"><span>下跌</span><b className="down">{stats.decliners}</b></div>
          <div className="mg-item"><span>涨停</span><b className="up">{stats.limitUp}</b></div>
          <div className="mg-item"><span>成交额</span><b>{formatAmount(stats.totalAmount)}</b></div>
        </div>
        <div className="breadth">
          <div className="breadth-labels">
            <span>市场宽度</span>
            <span>{stats.advancers} / {stats.total}</span>
          </div>
          <div className="breadth-bar">
            <i className="up" style={{ width: `${(stats.advancers / stats.total) * 100}%` }} />
            <i className="down" style={{ width: `${(stats.decliners / stats.total) * 100}%` }} />
          </div>
        </div>
        <div className="sector-list">
          {engine.market.sectors.map((sec) => (
            <button
              key={sec.key}
              className={`sector-row ${sectorFocus === sec.key ? 'active' : ''}`}
              onClick={() => clickSector(sec.key)}
            >
              <i className="dot" style={{ background: sec.tone }} />
              <span className="s-name">{sec.name}</span>
              <span className="s-count">{sec.count}</span>
              <span className={`s-pct ${toneOf(sec.avgPct)}`}>{pctText(sec.avgPct)}</span>
            </button>
          ))}
        </div>
        <footer className="panel-foot">DEMO 数据集 · 固定种子 · 非实时行情</footer>
      </aside>

      <aside className="panel panel-right">
        <PanelHead no="↗" title="目标锁定" en="TARGET LOCK" />
        {selected ? (
          <StockCard stock={selected} onOpen={() => open(selected)} />
        ) : (
          <div className="hint-card">
            <div className="reticle-mini" />
            <p>点击任意粒子锁定个股</p>
            <p className="dim">双击直接进入 K 线维度</p>
            <p className="dim">点击行业标签聚焦星团引力场</p>
          </div>
        )}
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 02 · kline                                                          */
/* ------------------------------------------------------------------ */

const PERIODS: { key: Period; zh: string }[] = [
  { key: 'day', zh: '日' },
  { key: 'week', zh: '周' },
  { key: 'month', zh: '月' },
];
const BAR_COUNTS = [160, 320, 640, 1023];

function RemoteQuoteCard({ quote, source }: { quote: RemoteQuote; source: RemoteSource }) {
  const tone = toneOf(quote.pct);
  return (
    <div className={`quote-card ${tone}`}>
      <div className="qc-head">
        <div>
          <strong>{quote.name}</strong>
          <span>{quote.symbol.toUpperCase()} · {source}</span>
        </div>
        <div className={`qc-price ${tone}`}>
          <b>{quote.price.toFixed(2)}</b>
          <span>{signed(quote.pct)}%</span>
        </div>
      </div>
      <div className="qc-grid">
        <div><span>今开</span><b>{quote.open.toFixed(2)}</b></div>
        <div><span>最高</span><b className="up">{quote.high.toFixed(2)}</b></div>
        <div><span>最低</span><b className="down">{quote.low.toFixed(2)}</b></div>
        <div><span>昨收</span><b>{quote.prevClose.toFixed(2)}</b></div>
        <div><span>成交额</span><b>{formatAmount(quote.amount)}</b></div>
        <div><span>换手</span><b>{quote.turnover.toFixed(2)}%</b></div>
        <div><span>总市值</span><b>{formatAmount(quote.marketCap)}</b></div>
        <div><span>涨跌</span><b className={tone}>{signed(quote.change)}</b></div>
      </div>
      <div className="qc-time">{quote.time || '—'} · 来源 {source === 'TENCENT' ? '腾讯行情' : '新浪财经'}</div>
    </div>
  );
}

function KlinePanels() {
  const engine = useEngine();
  const info = useStore((s) => s.klineInfo);
  const selected = useStore((s) => s.selected);
  const remote = useStore((s) => s.remote);
  const remoteLoading = useStore((s) => s.remoteLoading);
  const remoteError = useStore((s) => s.remoteError);
  const analysis = useStore((s) => s.analysis);
  const analysisStep = useStore((s) => s.analysisStep);
  const analysisBusy = useStore((s) => s.analysisBusy);
  const analysisRequirement = useStore((s) => s.analysisRequirement);
  const apiKey = useStore((s) => s.apiKey);
  const setScene = useStore((s) => s.setScene);
  const [depth, setDepth] = useState(0);
  const [xray, setXray] = useState(false);
  const [symbol, setSymbol] = useState('sh600519');
  const [source, setSource] = useState<RemoteSource>('TENCENT');
  const [period, setPeriod] = useState<Period>('day');
  const [count, setCount] = useState(320);

  const back = () => {
    audio.play('ui');
    setScene('universe');
  };

  const pull = async (sym = symbol) => {
    if (useStore.getState().remoteLoading) return;
    const st = useStore.getState();
    st.setRemoteLoading(true);
    st.setRemoteError('');
    audio.play('scan');
    try {
      const data = await fetchRemoteKline({ symbol: sym, source, period, count });
      const q = data.quote;
      const stock = barsToStock(
        { bars: data.bars, name: data.name, code: data.symbol.toUpperCase() },
        '真实行情',
        q
          ? {
              price: q.price,
              prevClose: q.prevClose,
              pct: q.pct,
              open: q.open,
              high: q.high,
              low: q.low,
              volume: q.volume,
              amount: q.amount,
              turnover: q.turnover,
              marketCap: q.marketCap,
              floatCap: q.marketCap,
            }
          : undefined,
      );
      st.applyRemote(stock, {
        source: data.source,
        symbol: data.symbol,
        name: data.name,
        period: data.period,
        quote: q,
      });
      engine.stage.showStock(stock);
      st.pushLog(`LIVE    ·  ${data.source} ${data.symbol.toUpperCase()} ${data.name} · ${data.bars.length} bars`);
      audio.play('lock');
    } catch (err) {
      st.setRemoteError(err instanceof Error ? err.message : '拉取失败');
      st.setRemoteLoading(false);
      audio.play('ui');
    }
  };

  const run = async () => {
    if (useStore.getState().analysisBusy) return;
    const st = useStore.getState();
    const stock = st.selected;
    if (!stock) {
      st.pushLog('AI      ·  未锁定标的，无法分析');
      audio.play('ui');
      return;
    }
    st.setAnalysisBusy(true);
    st.setAnalysisStep(0);
    st.setAnalysis(null);
    audio.play('scan');

    const remoteMeta = st.remote;
    const sourceLabel =
      st.dataMode === 'LIVE' && remoteMeta
        ? `${remoteMeta.source} · 真实行情`
        : st.dataMode === 'HISTORY'
          ? 'HISTORY · 本地导入'
          : 'DEMO · 模拟数据';
    const periodLabel =
      st.dataMode === 'LIVE' && remoteMeta
        ? PERIODS.find((p) => p.key === remoteMeta.period)?.zh ?? '日'
        : '日';

    try {
      const report = await runAnalysis({
        stock,
        requirement: st.analysisRequirement,
        apiKey: st.apiKey,
        model: st.apiModel,
        sourceLabel,
        periodLabel,
        onStep: (index, label, detail) => {
          st.setAnalysisStep(index);
          st.pushLog(`AI      ·  ${index + 1}/5 ${label} · ${detail}`);
        },
      });
      st.setAnalysis(report);
      st.setAnalysisStep(ANALYSIS_STEPS.length);
      st.pushLog(`AI      ·  结论 ${BIAS_LABEL[report.bias]} · 评分 ${report.score}/100 · ${report.engine}`);
      audio.play('lock');
    } catch (err) {
      st.pushLog(`AI      ·  失败 · ${err instanceof Error ? err.message : '未知错误'}`);
      audio.play('ui');
    } finally {
      st.setAnalysisBusy(false);
    }
  };

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="02" title="K线空间解构" en="K-LINE DIMENSION" />

        <div className="data-src">
          <div className="ds-title">
            真实行情接入 <span>TENCENT / SINA · NO KEY</span>
          </div>
          <div className="ds-row">
            <input
              className="ds-input"
              value={symbol}
              spellCheck={false}
              placeholder="600519 / sh600519"
              onChange={(e) => setSymbol(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void pull();
              }}
            />
            <button className="btn tiny primary" disabled={remoteLoading} onClick={() => void pull()}>
              {remoteLoading ? '拉取中…' : '拉取'}
            </button>
          </div>
          <div className="ds-row">
            <div className="seg ds-seg">
              <button className={source === 'TENCENT' ? 'active' : ''} onClick={() => setSource('TENCENT')}>腾讯</button>
              <button className={source === 'SINA' ? 'active' : ''} onClick={() => setSource('SINA')}>新浪</button>
            </div>
            <div className="seg ds-seg">
              {PERIODS.map((p) => (
                <button key={p.key} className={period === p.key ? 'active' : ''} onClick={() => setPeriod(p.key)}>
                  {p.zh}
                </button>
              ))}
            </div>
          </div>
          <div className="ds-row">
            <span className="ds-label">K线数量</span>
            <div className="seg ds-seg grow">
              {BAR_COUNTS.map((n) => (
                <button key={n} className={count === n ? 'active' : ''} onClick={() => setCount(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="ds-chips">
            {QUICK_SYMBOLS.map((q) => (
              <button
                key={q.symbol}
                className={`chip ${symbol === q.symbol ? 'active' : ''}`}
                onClick={() => {
                  setSymbol(q.symbol);
                  void pull(q.symbol);
                }}
              >
                {q.label}
              </button>
            ))}
          </div>
          {remoteError && <div className="ds-error">{remoteError}</div>}
          {remote && !remoteError && (
            <div className="ds-meta">
              当前 {remote.source} · {remote.symbol.toUpperCase()} · {remote.period} · {remote.quote ? '含实时快照' : '仅 K 线'}
            </div>
          )}
        </div>

        <div className={`ai-block ${analysisBusy ? 'is-busy' : ''}`}>
          <div className="ai-head">
            <span className="ds-title">AI 综合分析 <span>MULTI-FACTOR</span></span>
            <span className={`ai-engine ${apiKey ? 'on' : ''}`}>{apiKey ? 'DEEPSEEK' : 'LOCAL'}</span>
          </div>
          <textarea
            className="ai-req"
            rows={2}
            value={analysisRequirement}
            spellCheck={false}
            placeholder="自定义分析要求，例如：以波段视角评估未来 5 日风险收益比"
            onChange={(e) => useStore.getState().setAnalysisRequirement(e.target.value)}
          />
          <button
            className="btn primary wide"
            disabled={analysisBusy || !selected}
            onClick={() => void run()}
          >
            {analysisBusy ? '分析流水线执行中…' : analysis ? '重新运行综合分析' : '运行 AI 综合分析'}
          </button>
          {analysisStep >= 0 && (
            <ol className="ai-steps">
              {ANALYSIS_STEPS.map((label, i) => {
                const state = analysisStep > i ? 'done' : analysisStep === i ? 'active' : '';
                return (
                  <li key={label} className={state}>
                    <span className="ai-step-idx">{analysisStep > i ? '✓' : String(i + 1).padStart(2, '0')}</span>
                    <span className="ai-step-label">{label}</span>
                  </li>
                );
              })}
            </ol>
          )}
          {analysis && !analysisBusy && (
            <div className="ai-done">
              <b className={analysis.bias === 'BULLISH' ? 'up' : analysis.bias === 'BEARISH' ? 'down' : 'flat'}>
                {BIAS_LABEL[analysis.bias]} · {analysis.score}
              </b>
              <span>{analysis.engine === 'DEEPSEEK' ? 'DeepSeek 已参与推理' : '内置规则引擎'}</span>
            </div>
          )}
        </div>

        {info ? (
          <>
            <div className="kline-id">
              <div>
                <h2>{info.name}</h2>
                <span>{info.code}</span>
              </div>
              <div className={`kline-price ${toneOf(info.pct)}`}>
                <strong>{info.last.toFixed(2)}</strong>
                <span>{signed(info.pct)}%</span>
              </div>
            </div>
            <div className="kline-metrics">
              <div><span>MA5</span><b>{info.ma5.toFixed(2)}</b></div>
              <div><span>MA20</span><b>{info.ma20.toFixed(2)}</b></div>
              <div><span>MA60</span><b>{info.ma60.toFixed(2)}</b></div>
              <div><span>RSI14</span><b>{info.rsi.toFixed(1)}</b></div>
              <div><span>MACD</span><b className={toneOf(info.macd)}>{info.macd.toFixed(3)}</b></div>
              <div><span>DIF / DEA</span><b>{info.dif.toFixed(2)} / {info.dea.toFixed(2)}</b></div>
              <div><span>量比</span><b>{info.volumeRatio.toFixed(2)}</b></div>
              <div><span>区间</span><b>{info.min.toFixed(2)}–{info.max.toFixed(2)}</b></div>
            </div>
            <div className="control-block">
              <label>
                <span>3D 拉伸</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(depth * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setDepth(v);
                    engine.stage.setKlineDepth(v);
                  }}
                />
              </label>
              <button
                className={`btn toggle ${xray ? 'on' : ''}`}
                onClick={() => {
                  const on = !xray;
                  setXray(on);
                  engine.stage.setKlineXray(on ? 1 : 0);
                  audio.play('tick');
                }}
              >
                透视模式 {xray ? 'ON' : 'OFF'}
              </button>
            </div>
            <footer className="panel-foot">成交量分布为历史估算 · 非逐笔成交</footer>
          </>
        ) : (
          <div className="hint-card"><p>正在构建 K 线几何…</p></div>
        )}
        <button className="btn ghost wide" onClick={back}>← 返回量化宇宙</button>
      </aside>

      <aside className="panel panel-right slim">
        <PanelHead
          no="↗"
          title={analysis ? 'AI 综合分析' : remote?.quote ? '实时快照' : '维度说明'}
          en={analysis ? 'AI VERDICT' : remote?.quote ? 'LIVE QUOTE' : 'DIMENSION'}
        />
        {analysis && <AnalysisReportCard report={analysis} />}
        {remote?.quote ? (
          <RemoteQuoteCard quote={remote.quote} source={remote.source} />
        ) : (
          !analysis && selected && <StockCard stock={selected} onOpen={() => undefined} />
        )}
        <div className="legend-card">
          <p><i className="lg up" />红涨 · 实体高度 = 开盘收盘差</p>
          <p><i className="lg cyan" />均线光带 = MA5 / MA20 / MA60</p>
          <p><i className="lg gold" />下沉平面 = 成交量体积</p>
          <p><i className="lg violet" />透视层 = 筹码价格分布</p>
        </div>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 03 · scanner                                                        */
/* ------------------------------------------------------------------ */
function ScannerPanels() {
  const engine = useEngine();
  const screen = useStore((s) => s.screen);
  const requestScreen = useStore((s) => s.requestScreen);
  const selected = useStore((s) => s.selected);
  const selectStock = useStore((s) => s.selectStock);
  const setScene = useStore((s) => s.setScene);

  const open = (pick: ScreenPick) => {
    audio.play('ui');
    selectStock(pick.stock);
    engine.stage.showStock(pick.stock);
    engine.stage.setScene('kline');
    setScene('kline');
  };

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="03" title="全市场极速扫描" en="QUANT SCANNER" />
        {screen ? (
          <>
            <div className="scan-params">
              <span>成交额 ≥ {screen.params.minAmount} 亿</span>
              <span>流通 ≥ {screen.params.minCap} 亿</span>
              <span>量比 ≥ {screen.params.volMultiplier}×</span>
              <span>RSI {screen.params.rsiMin}–{screen.params.rsiMax}</span>
              <span>波动 ≤ {screen.params.maxVol}%</span>
            </div>
            <ol className="stage-list">
              {screen.stages.map((s, i) => (
                <li key={s.key}>
                  <span className="st-idx">{i}</span>
                  <div className="st-body">
                    <b>{s.label}</b>
                    <span>{s.detail}</span>
                  </div>
                  <span className="st-count">{s.count}</span>
                </li>
              ))}
            </ol>
            <button
              className="btn primary wide"
              onClick={() => {
                audio.play('scan');
                requestScreen();
              }}
            >
              重新扫描全市场
            </button>
          </>
        ) : (
          <div className="hint-card"><p>等待扫描光束…</p></div>
        )}
        <footer className="panel-foot">2800 个矩阵实例 · 逐级真实过滤</footer>
      </aside>

      <aside className="panel panel-right">
        <PanelHead no="↗" title="候选池" en="CANDIDATES" />
        {screen ? (
          <div className="pick-list">
            {screen.picks.slice(0, 8).map((p, i) => (
              <button
                key={p.stock.code}
                className={`pick ${selected?.id === p.stock.id ? 'active' : ''}`}
                onClick={() => open(p)}
              >
                <span className="pk-rank">{String(i + 1).padStart(2, '0')}</span>
                <div className="pk-body">
                  <div className="pk-top">
                    <b>{p.stock.name}</b>
                    <span className={toneOf(p.stock.pct)}>{pctText(p.stock.pct)}</span>
                  </div>
                  <div className="pk-meta">
                    <span>{p.stock.code}</span>
                    <span>RSI {p.rsi.toFixed(0)}</span>
                    <span>量比 {p.volMult.toFixed(1)}×</span>
                  </div>
                  <div className="pk-score">
                    <i style={{ width: `${Math.min(100, p.score)}%` }} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="hint-card"><p>扫描完成后在此显示候选</p></div>
        )}
        <footer className="panel-foot">仅演示筛选逻辑 · 不构成任何投资建议</footer>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 04 · timeline                                                       */
/* ------------------------------------------------------------------ */
function TimelinePanels() {
  const engine = useEngine();
  const tmProgress = useStore((s) => s.tmProgress);
  const tmYear = useStore((s) => s.tmYear);
  const setTm = useStore((s) => s.setTm);
  const [speed, setSpeed] = useState(1);
  const { bars, bt } = getTimeMachine();
  const m = bt.metrics;

  const seek = (p: number) => {
    const i = Math.min(bars.length - 1, Math.max(0, Math.round(p * (bars.length - 1))));
    const year = Number(bars[i].date.slice(0, 4));
    setTm(p, year);
    engine.stage.setTimelineProgress(p);
  };

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="04" title="十年行情时间机器" en="TIME MACHINE" />
        <div className="tm-metrics">
          <div><span>策略总收益</span><b className={toneOf(m.totalReturn)}>{signed(m.totalReturn)}%</b></div>
          <div><span>年化</span><b className={toneOf(m.annual)}>{signed(m.annual)}%</b></div>
          <div><span>最大回撤</span><b className="down">{m.maxDrawdown.toFixed(1)}%</b></div>
          <div><span>Sharpe</span><b>{m.sharpe.toFixed(2)}</b></div>
          <div><span>交易次数</span><b>{m.trades}</b></div>
          <div><span>胜率</span><b>{m.winRate.toFixed(0)}%</b></div>
          <div><span>持仓占比</span><b>{m.exposure.toFixed(0)}%</b></div>
          <div><span>基准收益</span><b className={toneOf(m.benchmarkReturn)}>{signed(m.benchmarkReturn)}%</b></div>
        </div>
        <div className="control-block">
          <div className="tm-seek">
            <span className="tm-year">{tmYear}</span>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(tmProgress * 1000)}
              onChange={(e) => seek(Number(e.target.value) / 1000)}
            />
          </div>
          <div className="tm-buttons">
            <button
              className="btn primary"
              onClick={() => {
                audio.play('tick');
                engine.stage.playTimeline(7 / speed);
              }}
            >
              ▶ 回放十年
            </button>
            {[1, 2, 4].map((s) => (
              <button
                key={s}
                className={`btn toggle ${speed === s ? 'on' : ''}`}
                onClick={() => setSpeed(s)}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
        <footer className="panel-foot">双均线 10/40 · 收盘信号 · 次日开盘成交 · 双边 0.08% 费率</footer>
      </aside>

      <aside className="panel panel-right">
        <PanelHead no="↗" title="年度切片" en="YEARLY SLICES" />
        <div className="years">
          {bt.years.map((y) => (
            <div className="year-row" key={y.year}>
              <span>{y.year}</span>
              <div className="year-bar">
                <i
                  className={y.ret >= 0 ? 'up' : 'down'}
                  style={{ width: `${Math.min(100, Math.abs(y.ret) * 4 + 6)}%` }}
                />
              </div>
              <b className={toneOf(y.ret)}>{signed(y.ret)}%</b>
            </div>
          ))}
        </div>
        <footer className="panel-foot">指数序列为固定种子模拟 · 回测无未来函数</footer>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 05 · event                                                          */
/* ------------------------------------------------------------------ */
function EventPanels() {
  const engine = useEngine();
  const eventId = useStore((s) => s.eventId);
  const setEventId = useStore((s) => s.setEventId);
  const evt = getEvent(eventId);
  const layerLabels = ['事件源', '宏观变量', '行业', '产业链', '公司'];

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="05" title="事件蝴蝶效应" en="EVENT PROPAGATION" />
        <div className="event-chips">
          {['ai', 'fed-cut', 'oil', 'nev', 'semi'].map((id) => {
            const e = getEvent(id);
            return (
              <button
                key={id}
                className={`chip ${id === eventId ? 'active' : ''}`}
                onClick={() => {
                  audio.play('ui');
                  setEventId(id);
                }}
              >
                {e.title}
              </button>
            );
          })}
        </div>
        <div className="event-title">
          <span className="evt-cat">{evt.category} · {evt.when}</span>
          <h2>{evt.title}</h2>
          <span className="evt-en">{evt.en}</span>
        </div>
        <ul className="narrative">
          {evt.narrative.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <footer className="panel-foot">点击节点聚焦传导路径</footer>
      </aside>

      <aside className="panel panel-right">
        <PanelHead no="↗" title="传导层级" en="LAYERS" />
        <div className="layer-legend">
          {layerLabels.map((label, i) => {
            const count = evt.nodes.filter((n) => n.layer === i).length;
            return (
              <div className="layer-row" key={label}>
                <i className={`layer-dot l${i}`} />
                <span>{label}</span>
                <b>{count}</b>
              </div>
            );
          })}
        </div>
        <div className="impact">
          <span className="block-label">行业影响参考（演示）</span>
          {evt.sectorImpact.map((s) => (
            <div className="impact-row" key={s.name}>
              <span>{s.name}</span>
              <b className={toneOf(s.pct)}>{pctText(s.pct)}</b>
            </div>
          ))}
        </div>
        <div className="disclaimer">{evt.disclaimer}</div>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 06 · command                                                        */
/* ------------------------------------------------------------------ */
function CommandPanels() {
  const engine = useEngine();
  const log = useStore((s) => s.log);
  const selected = useStore((s) => s.selected);
  const screen = useStore((s) => s.screen);
  const stats = engine.market.stats;

  return (
    <>
      <aside className="panel panel-left">
        <PanelHead no="06" title="量化超级终端" en="COMMAND CENTER" />
        <div className="cmd-grid">
          <div><span>样本</span><b>{stats.total}</b></div>
          <div><span>上涨</span><b className="up">{stats.advancers}</b></div>
          <div><span>下跌</span><b className="down">{stats.decliners}</b></div>
          <div><span>中位涨跌</span><b className={toneOf(stats.medianPct)}>{pctText(stats.medianPct)}</b></div>
          <div><span>成交额</span><b>{formatAmount(stats.totalAmount)}</b></div>
          <div><span>总市值</span><b>{formatAmount(stats.totalCap)}</b></div>
        </div>
        <span className="block-label">行业强度</span>
        <div className="strength-list">
          {[...engine.market.sectors]
            .sort((a, b) => b.strength - a.strength)
            .slice(0, 7)
            .map((sec) => (
              <div className="strength-row" key={sec.key}>
                <span>{sec.name}</span>
                <div className="strength-bar"><i style={{ width: `${sec.strength}%`, background: sec.tone }} /></div>
                <b>{sec.strength.toFixed(0)}</b>
              </div>
            ))}
        </div>
        <footer className="panel-foot">本地计算 · 单 WebGL 上下文 · 无后端</footer>
      </aside>

      <aside className="panel panel-right">
        <PanelHead no="↗" title="系统日志" en="SYSTEM LOG" />
        <div className="console">
          {log.map((line, i) => (
            <div className="log-line" key={`${line}-${i}`}>
              <span className="log-time">{(i + 1).toString().padStart(2, '0')}</span>
              <span>{line}</span>
            </div>
          ))}
          <div className="log-line cursor"><span className="log-time">›</span><span className="blink">_</span></div>
        </div>
        {selected && (
          <div className="cmd-selected">
            <span>当前锁定</span>
            <b>{selected.name}</b>
            <span className={toneOf(selected.pct)}>{pctText(selected.pct)}</span>
          </div>
        )}
        {screen && (
          <div className="cmd-picks">
            <span className="block-label">扫描候选</span>
            {screen.picks.slice(0, 4).map((p) => (
              <div key={p.stock.code}>
                <span>{p.stock.name}</span>
                <b className={toneOf(p.stock.pct)}>{pctText(p.stock.pct)}</b>
              </div>
            ))}
          </div>
        )}
        <footer className="panel-foot">数据是模拟的，视觉不是</footer>
      </aside>
    </>
  );
}

export function ScenePanels() {
  const scene = useStore((s) => s.scene);
  if (scene === 'universe') return <UniversePanels />;
  if (scene === 'kline') return <KlinePanels />;
  if (scene === 'scanner') return <ScannerPanels />;
  if (scene === 'timeline') return <TimelinePanels />;
  if (scene === 'event') return <EventPanels />;
  return <CommandPanels />;
}
