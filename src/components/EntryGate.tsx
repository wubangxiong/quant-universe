import { useState } from 'react';
import { useEngine } from './context';
import { useStore } from '../store/useStore';
import { fetchRemoteKline, QUICK_SYMBOLS, type Period, type RemoteSource } from '../data/remote';
import { barsToStock } from '../data/importData';
import { DEFAULT_PARAMS, runScreen } from '../data/screener';
import { formatAmount, pctText } from '../data/indicators';
import { ANALYSIS_STEPS, BIAS_LABEL, runAnalysis } from '../data/analyzer';
import { maskKey } from '../data/deepseek';
import { audio } from '../audio/AudioEngine';

const PERIODS: { key: Period; zh: string }[] = [
  { key: 'day', zh: '日线' },
  { key: 'week', zh: '周线' },
  { key: 'month', zh: '月线' },
];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Launch gate. Two entry paths:
 *  - SYMBOL: pull real Tencent/Sina K-line for one ticker, then deep-dive the K-line scene
 *  - MARKET: run the real multi-stage screener across the 2800-symbol dataset
 * The DeepSeek key is optional and only kept in localStorage.
 */
export function EntryGate({ onOpenKey }: { onOpenKey: () => void }) {
  const engine = useEngine();
  const stats = engine.market.stats;
  const apiKey = useStore((s) => s.apiKey);
  const apiModel = useStore((s) => s.apiModel);

  const [tab, setTab] = useState<'symbol' | 'market'>('symbol');
  const [symbol, setSymbol] = useState('600519');
  const [source, setSource] = useState<RemoteSource>('TENCENT');
  const [period, setPeriod] = useState<Period>('day');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoMovie, setAutoMovie] = useState(true);

  /**
   * One-click flow: pull real K-line -> enter the kline dimension -> run the
   * five-step analysis pipeline -> optionally roll the narrated movie.
   * Analysis keeps running after the gate unmounts because it drives the
   * global store, which the kline panels subscribe to.
   */
  const oneClick = async (raw = symbol, withMovie = autoMovie) => {
    if (loading) return;
    setError('');
    setLoading(true);
    audio.play('scan');
    try {
      const data = await fetchRemoteKline({ symbol: raw, source, period, count: 360 });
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
      const st = useStore.getState();
      st.setAnalysis(null);
      st.setAnalysisStep(-1);
      st.applyRemote(stock, {
        source: data.source,
        symbol: data.symbol,
        name: data.name,
        period: data.period,
        quote: q,
      });
      engine.stage.showStock(stock);
      st.setScene('kline');
      st.setEntryMode('symbol');
      st.setEntered(true);
      st.pushLog(`ENTER  ·  ${data.source} ${data.symbol.toUpperCase()} ${data.name} · ${data.bars.length} bars`);
      audio.play('lock');

      // re-read the store after applyRemote (it clears the previous report)
      const run = useStore.getState();
      run.setAnalysisBusy(true);
      run.setAnalysisStep(0);
      try {
        const report = await runAnalysis({
          stock,
          requirement: run.analysisRequirement,
          apiKey: run.apiKey,
          model: run.apiModel,
          sourceLabel: `${data.source} · 真实行情`,
          periodLabel: PERIODS.find((p) => p.key === data.period)?.zh ?? '日',
          onStep: (index, label, detail) => {
            const cur = useStore.getState();
            cur.setAnalysisStep(index);
            cur.pushLog(`AI      ·  ${index + 1}/5 ${label} · ${detail}`);
          },
        });
        const cur = useStore.getState();
        cur.setAnalysis(report);
        cur.setAnalysisStep(ANALYSIS_STEPS.length);
        cur.pushLog(`AI      ·  结论 ${BIAS_LABEL[report.bias]} · 评分 ${report.score}/100 · ${report.engine}`);
        audio.play('lock');
        if (withMovie) {
          await wait(900);
          engine.director.play(useStore.getState().duration);
        }
      } catch (err) {
        useStore.getState().pushLog(`AI      ·  失败 · ${err instanceof Error ? err.message : '未知错误'}`);
        audio.play('ui');
      } finally {
        useStore.getState().setAnalysisBusy(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '行情拉取失败');
      audio.play('ui');
    } finally {
      setLoading(false);
    }
  };

  const enterMarket = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    audio.play('scan');
    await wait(560);
    const st = useStore.getState();
    const outcome = runScreen(engine.market.stocks, DEFAULT_PARAMS);
    st.setAnalysis(null);
    st.setAnalysisStep(-1);
    st.setScreen(outcome);
    st.setScene('scanner');
    st.setEntryMode('market');
    st.setEntered(true);
    st.pushLog(`ENTER  ·  scan ${outcome.total} symbols · ${outcome.picks.length} candidates`);
    audio.play('lock');
    setLoading(false);
  };

  const skip = () => {
    audio.play('ui');
    const st = useStore.getState();
    st.setEntryMode(null);
    st.setEntered(true);
    st.pushLog('ENTER  ·  demo universe · no symbol selected');
  };

  return (
    <div className="entry-gate">
      <div className="eg-scanline" />
      <div className="eg-card">
        <header className="eg-head">
          <span className="eg-kicker">QUANT UNIVERSE · 全市场透视引擎</span>
          <h1>
            量化宇宙 <em>启动序列</em>
          </h1>
          <p>选择一条路径进入：指定标的深潜 K 线，或扫描全市场候选池。</p>
        </header>

        <div className="eg-tabs">
          <button className={tab === 'symbol' ? 'active' : ''} onClick={() => { setTab('symbol'); audio.play('hover'); }}>
            <b>01 · 指定标的</b>
            <span>SYMBOL DEEP DIVE</span>
          </button>
          <button className={tab === 'market' ? 'active' : ''} onClick={() => { setTab('market'); audio.play('hover'); }}>
            <b>02 · 扫描全市场</b>
            <span>MARKET SCAN</span>
          </button>
        </div>

        {tab === 'symbol' ? (
          <div className="eg-panel">
            <label className="eg-label">
              股票代码 <span>支持 600519 / sh600519 / sz000001</span>
            </label>
            <div className="eg-input-row">
              <input
                className="eg-input"
                value={symbol}
                spellCheck={false}
                placeholder="输入 6 位 A 股代码"
                onChange={(e) => setSymbol(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void oneClick();
                }}
              />
              <button className="btn primary" disabled={loading} onClick={() => void oneClick()}>
                {loading ? '连接行情…' : '⚡ 一键生成 AI 结论'}
              </button>
            </div>
            <div className="eg-opt-row">
              <div className="seg">
                <button className={source === 'TENCENT' ? 'active' : ''} onClick={() => setSource('TENCENT')}>腾讯</button>
                <button className={source === 'SINA' ? 'active' : ''} onClick={() => setSource('SINA')}>新浪</button>
              </div>
              <div className="seg">
                {PERIODS.map((p) => (
                  <button key={p.key} className={period === p.key ? 'active' : ''} onClick={() => setPeriod(p.key)}>
                    {p.zh}
                  </button>
                ))}
              </div>
            </div>
            <div className="eg-quick">
              {QUICK_SYMBOLS.map((q) => (
                <button
                  key={q.symbol}
                  className={`chip ${symbol === q.symbol || symbol === q.symbol.slice(2) ? 'active' : ''}`}
                  onClick={() => {
                    setSymbol(q.symbol);
                    void oneClick(q.symbol);
                  }}
                >
                  {q.label}
                </button>
              ))}
            </div>
            <label className="eg-auto">
              <input
                type="checkbox"
                checked={autoMovie}
                onChange={(e) => {
                  setAutoMovie(e.target.checked);
                  audio.play('hover');
                }}
              />
              <span>生成后自动放映电影 · 分镜解说该标的与 AI 分析结论</span>
            </label>
            {error && <div className="eg-error">{error}</div>}
            <div className="eg-meta">真实行情 · 腾讯 / 新浪 · 360 根 K 线 · 六维评分与 AI 结论（Key 可选）</div>
          </div>
        ) : (
          <div className="eg-panel">
            <div className="eg-market">
              <div><span>全市场样本</span><b>{stats.total}</b></div>
              <div><span>上涨</span><b className="up">{stats.advancers}</b></div>
              <div><span>下跌</span><b className="down">{stats.decliners}</b></div>
              <div><span>成交额</span><b>{formatAmount(stats.totalAmount)}</b></div>
            </div>
            <div className="eg-sectors">
              {engine.market.sectors.slice(0, 6).map((sec) => (
                <div key={sec.key} className="eg-sector">
                  <i style={{ background: sec.tone }} />
                  <span>{sec.name}</span>
                  <b className={sec.avgPct >= 0 ? 'up' : 'down'}>{pctText(sec.avgPct)}</b>
                </div>
              ))}
            </div>
            <button className="btn primary wide" disabled={loading} onClick={() => void enterMarket()}>
              {loading ? '扫描矩阵中…' : '开始全市场扫描 →'}
            </button>
            <p className="eg-hint">
              2800 个矩阵实例 · 流动性 / 趋势结构 / 量能异动 / 波动率包络 四级过滤
            </p>
            <div className="eg-params">
              <span>成交额 ≥ {DEFAULT_PARAMS.minAmount} 亿</span>
              <span>流通 ≥ {DEFAULT_PARAMS.minCap} 亿</span>
              <span>量比 ≥ {DEFAULT_PARAMS.volMultiplier}×</span>
              <span>RSI {DEFAULT_PARAMS.rsiMin}–{DEFAULT_PARAMS.rsiMax}</span>
            </div>
          </div>
        )}

        <div className="eg-api">
          <div className="eg-api-head">
            <b>DeepSeek API</b>
            <span className={apiKey ? 'on' : ''}>
              {apiKey
                ? `已配置（${maskKey(apiKey)}）· AI 分析将调用 DeepSeek`
                : '未配置 · AI 分析将使用内置规则引擎'}
            </span>
          </div>
          <div className="eg-api-row">
            <button className="btn" type="button" onClick={onOpenKey}>
              {apiKey ? '更换 / 清除 Key' : '配置我的 DeepSeek Key'}
            </button>
            <span className="eg-api-model">{apiModel === 'deepseek-reasoner' ? 'R1 · 推理' : 'V3 · 通用'}</span>
          </div>
          <p className="eg-hint">
            浏览器直连 api.deepseek.com · Key 仅存本机 localStorage · 若网络或 CORS 受限将自动回退内置规则引擎
          </p>
        </div>

        <footer className="eg-foot">
          <button className="eg-skip" onClick={skip}>跳过 · 直接进入演示 ↗</button>
          <span>数据与 AI 结论仅用于研究演示，不构成任何投资建议</span>
        </footer>
      </div>
    </div>
  );
}
