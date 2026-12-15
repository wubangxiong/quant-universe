import { useCallback, useEffect, useRef, useState } from 'react';
import { useEngine } from './context';
import { useStore, SCENE_META, type Quality, type Ratio } from '../store/useStore';
import { formatAmount, pctText } from '../data/indicators';
import { audio } from '../audio/AudioEngine';
import { ScenePanels } from './panels';
import { applyScene, toggleFullscreen, toggleMovie } from './actions';
import { Shortcuts } from './Shortcuts';
import { EntryGate } from './EntryGate';
import { StrategyVerdictModal } from './StrategyVerdict';
import KeyModal from './KeyModal';
import ProModal from './ProModal';
import { getEvent } from '../data/events';
import { runScreen } from '../data/screener';
import { barsToStock, parseKlineFile } from '../data/importData';

function toneOf(v: number): string {
  if (v > 0.0001) return 'up';
  if (v < -0.0001) return 'down';
  return 'flat';
}

const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high', 'cinema'];
const QUALITY_ZH: Record<Quality, string> = { low: '低', medium: '中', high: '高', cinema: '电影' };
const RATIO_ORDER: Ratio[] = ['16:9', '9:16', '1:1'];
const PRO_SEEN_KEY = 'quant-universe.pro.seen';

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="clock">{now.toLocaleTimeString('zh-CN', { hour12: false })}</span>;
}

function TopBar({ onOpenKey, onOpenPro }: { onOpenKey: () => void; onOpenPro: () => void }) {
  const engine = useEngine();
  const stats = engine.market.stats;
  const scene = useStore((s) => s.scene);
  const dataMode = useStore((s) => s.dataMode);
  const remote = useStore((s) => s.remote);
  const selectedId = useStore((s) => s.selected?.id);
  const apiKey = useStore((s) => s.apiKey);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState('');

  const showingRemote = dataMode === 'LIVE' && scene === 'kline' && !!remote;
  const showingImported = dataMode === 'HISTORY' && scene === 'kline' && selectedId === -1;
  const mode =
    scene === 'timeline'
      ? { cls: 'replay', text: 'REPLAY · 历史回放' }
      : showingRemote
        ? { cls: 'live', text: `${remote.source} · 真实行情` }
        : showingImported
          ? { cls: 'history', text: 'HISTORY · 本地导入' }
          : { cls: 'demo', text: 'DEMO · 模拟数据' };

  const onFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseKlineFile(file.name, text);
      const stock = barsToStock(parsed);
      const st = useStore.getState();
      st.importStock(stock);
      st.setScene('kline');
      engine.stage.showStock(stock);
      st.pushLog(`DATA    ·  IMPORT ${stock.name} · ${parsed.bars.length} bars`);
      setImportError('');
      audio.play('lock');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败');
    }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-line">
          <span className="brand-dot" />
          QUANT <em>UNIVERSE</em>
        </div>
        <div className="brand-sub">量化宇宙 · 全市场透视引擎</div>
      </div>
      <div className="top-stats">
        <div><span>上涨</span><b className="up">{stats.advancers}</b></div>
        <div><span>下跌</span><b className="down">{stats.decliners}</b></div>
        <div><span>涨停</span><b className="up">{stats.limitUp}</b></div>
        <div><span>成交额</span><b>{formatAmount(stats.totalAmount)}</b></div>
        <div><span>指数</span><b className={toneOf(stats.indexPct)}>{pctText(stats.indexPct)}</b></div>
      </div>
      <div className="top-right">
        <span
          className={`engine-status${apiKey ? '' : ' off'}`}
          title={apiKey ? '已配置本机 Key，AI 分析将直连 DeepSeek' : '未配置 Key，使用内置规则引擎'}
        >
          <i className="dot" />
          {apiKey ? 'DEEPSEEK 引擎在线' : '本地规则引擎'}
        </span>
        <button
          className={`hd-link${apiKey ? ' ok' : ''}`}
          type="button"
          onClick={onOpenKey}
          title={apiKey ? 'DeepSeek Key 已配置（仅存本机）' : '配置你自己的 DeepSeek API Key'}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
            <circle cx="8" cy="15" r="4" />
            <path d="m11 12 9-9M17 3l4 4M15 5l3 3" />
          </svg>
          <span>{apiKey ? 'API ✓' : 'API'}</span>
        </button>
        <button className="hd-link gold" type="button" onClick={onOpenPro} title="专业量化 · 扫码交流">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
            <path d="M3 8l4 3 5-6 5 6 4-3-2 11H5L3 8Z" />
          </svg>
          <span>专业量化</span>
        </button>
        {importError && <span className="import-error">{importError}</span>}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.json,.txt"
          className="file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.currentTarget.value = '';
          }}
        />
        <button className="btn tiny" onClick={() => fileRef.current?.click()}>
          导入K线
        </button>
        {dataMode === 'HISTORY' && (
          <button
            className="btn tiny ghost"
            onClick={() => {
              useStore.getState().resetData();
              audio.play('ui');
            }}
          >
            恢复 DEMO
          </button>
        )}
        <span className={`demo-badge ${mode.cls}`}>{mode.text}</span>
        <Clock />
      </div>
    </header>
  );
}

function SceneNav() {
  const scene = useStore((s) => s.scene);
  const setScene = useStore((s) => s.setScene);
  return (
    <nav className="scene-nav">
      {SCENE_META.map((m) => (
        <button
          key={m.key}
          className={`sn-item ${scene === m.key ? 'active' : ''}`}
          onClick={() => {
            audio.play('ui');
            setScene(m.key);
          }}
        >
          <span className="sn-no">{m.no}</span>
          <span className="sn-text">
            <b>{m.zh}</b>
            <i>{m.en}</i>
          </span>
        </button>
      ))}
    </nav>
  );
}

function ControlBar() {
  const engine = useEngine();
  const movie = useStore((s) => s.movie);
  const duration = useStore((s) => s.duration);
  const ratio = useStore((s) => s.ratio);
  const quality = useStore((s) => s.quality);
  const sound = useStore((s) => s.sound);
  const subtitles = useStore((s) => s.subtitles);
  const hiddenUI = useStore((s) => s.hiddenUI);
  const setRatio = useStore((s) => s.setRatio);
  const setQuality = useStore((s) => s.setQuality);
  const toggleSound = useStore((s) => s.toggleSound);
  const toggleSubtitles = useStore((s) => s.toggleSubtitles);
  const toggleHiddenUI = useStore((s) => s.toggleHiddenUI);

  const cycleRatio = () => {
    setRatio(RATIO_ORDER[(RATIO_ORDER.indexOf(ratio) + 1) % RATIO_ORDER.length]);
    audio.play('ui');
  };
  const cycleQuality = () => {
    setQuality(QUALITY_ORDER[(QUALITY_ORDER.indexOf(quality) + 1) % QUALITY_ORDER.length]);
    audio.play('ui');
  };

  return (
    <div className="controlbar">
      <div className="cb-main">
        <button className="btn primary" onClick={() => toggleMovie(engine)}>
          {movie ? '■ 停止电影' : '▶ 电影模式'}
        </button>
        <div className="seg">
          {([15, 30, 60] as const).map((d) => (
            <button
              key={d}
              className={duration === d ? 'active' : ''}
              onClick={() => {
                audio.play('ui');
                engine.director.play(d);
              }}
            >
              {d}s
            </button>
          ))}
        </div>
      </div>
      <div className="cb-side">
        <button className="btn" onClick={cycleRatio}>比例 {ratio}</button>
        <button className="btn" onClick={cycleQuality}>画质 {QUALITY_ZH[quality]}</button>
        <button className="btn" onClick={() => { toggleSound(); audio.play('ui'); }}>
          音效 {sound ? '开' : '关'}
        </button>
        <button className="btn" onClick={() => { toggleSubtitles(); audio.play('ui'); }}>
          字幕 {subtitles ? '开' : '关'}
        </button>
        <button className={`btn ${hiddenUI ? 'on' : ''}`} onClick={() => { toggleHiddenUI(); audio.play('ui'); }}>
          录屏模式
        </button>
        <button className="btn" onClick={toggleFullscreen}>全屏</button>
      </div>
    </div>
  );
}

function Overlay() {
  const engine = useEngine();
  const movie = useStore((s) => s.movie);
  const moviePaused = useStore((s) => s.moviePaused);
  const progress = useStore((s) => s.movieProgress);
  const subtitles = useStore((s) => s.subtitles);
  const subtitle = useStore((s) => s.subtitle);
  const sceneTitle = useStore((s) => s.sceneTitle);
  const showLogo = useStore((s) => s.showLogo);
  const togglePauseMovie = useStore((s) => s.togglePauseMovie);
  const setShowLogo = useStore((s) => s.setShowLogo);

  return (
    <div className="overlay">
      {sceneTitle && (
        <div className="scene-title" key={sceneTitle}>
          <span className="st-kicker">QUANT UNIVERSE · 量化宇宙</span>
          <h1>{sceneTitle}</h1>
        </div>
      )}

      {subtitles && subtitle && (
        <div className="subtitle" key={subtitle}>
          <span>{subtitle}</span>
        </div>
      )}

      {movie && (
        <>
          <div className="movie-progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          <div className="movie-controls">
            <button className="btn" onClick={togglePauseMovie}>
              {moviePaused ? '▶ 继续' : '❚❚ 暂停'}
            </button>
            <button className="btn" onClick={() => engine.director.stop()}>■ 退出电影</button>
          </div>
          {moviePaused && <div className="paused-flag">PAUSED</div>}
        </>
      )}

      {showLogo && (
        <div className="logo-overlay">
          <div className="logo-ring" />
          <h1>QUANT <em>UNIVERSE</em></h1>
          <p>量化宇宙 · 全市场透视引擎</p>
          <div className="logo-tags">
            <span>REACT + THREE.JS</span>
            <span>NO BACKEND</span>
            <span>MIT LICENSE</span>
          </div>
          <button className="btn ghost" onClick={() => setShowLogo(false)}>返回控制台</button>
        </div>
      )}
    </div>
  );
}

export function Hud() {
  const engine = useEngine();
  const movie = useStore((s) => s.movie);
  const moviePaused = useStore((s) => s.moviePaused);
  const hiddenUI = useStore((s) => s.hiddenUI);
  const entered = useStore((s) => s.entered);
  const scene = useStore((s) => s.scene);
  const sound = useStore((s) => s.sound);
  const quality = useStore((s) => s.quality);
  const screenRunId = useStore((s) => s.screenRunId);
  const eventId = useStore((s) => s.eventId);
  const verdict = useStore((s) => s.verdict);
  const firstScene = useRef(true);
  const [keyOpen, setKeyOpen] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const openKey = useCallback(() => setKeyOpen(true), []);
  const closeKey = useCallback(() => setKeyOpen(false), []);
  const openPro = useCallback(() => setProOpen(true), []);
  const closePro = useCallback(() => {
    setProOpen(false);
    try {
      window.sessionStorage.setItem(PRO_SEEN_KEY, '1');
    } catch {
      /* 忽略 */
    }
  }, []);

  useEffect(() => {
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(PRO_SEEN_KEY) === '1';
    } catch {
      seen = false;
    }
    if (seen) return;
    const timer = window.setTimeout(() => {
      setProOpen(true);
      try {
        window.sessionStorage.setItem(PRO_SEEN_KEY, '1');
      } catch {
        /* 忽略 */
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('is-movie', movie);
  }, [movie]);

  useEffect(() => {
    document.body.classList.toggle('hide-ui', hiddenUI);
  }, [hiddenUI]);

  useEffect(() => {
    if (!movie) return;
    if (moviePaused) engine.director.pause();
    else engine.director.resume();
  }, [moviePaused, movie, engine]);

  useEffect(() => {
    audio.setEnabled(sound);
  }, [sound]);

  useEffect(() => {
    engine.stage.setQuality(quality);
  }, [quality, engine]);

  // store scene → 3D stage. The movie director drives the stage itself.
  useEffect(() => {
    if (firstScene.current) {
      firstScene.current = false;
      return;
    }
    if (useStore.getState().movie) return;
    applyScene(engine, scene);
  }, [scene, engine]);

  // "重新扫描" button bumps screenRunId while already inside the scanner scene.
  useEffect(() => {
    if (screenRunId === 0) return;
    const st = useStore.getState();
    if (st.movie || st.scene !== 'scanner') return;
    const outcome = st.screen ?? runScreen(engine.market.stocks);
    st.setScreen(outcome);
    engine.stage.runScanner(outcome);
    audio.play('scan');
  }, [screenRunId, engine]);

  // switching event chips while inside the event scene
  useEffect(() => {
    const st = useStore.getState();
    if (st.movie || st.scene !== 'event') return;
    engine.stage.showEvent(getEvent(eventId));
  }, [eventId, engine]);

  useEffect(() => {
    const unlock = () => {
      audio.unlock();
      audio.setEnabled(useStore.getState().sound);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const meta = SCENE_META.find((m) => m.key === scene);
    if (meta) useStore.getState().pushLog(`SCENE  ·  ${meta.no} ${meta.zh}`);
  }, [scene]);

  return (
    <div className="hud">
      <Shortcuts />
      <TopBar onOpenKey={openKey} onOpenPro={openPro} />
      <SceneNav />
      <ScenePanels />
      <ControlBar />
      <Overlay />
      {verdict && <StrategyVerdictModal result={verdict} />}
      {!entered && <EntryGate onOpenKey={openKey} />}
      {hiddenUI && (
        <button className="restore-ui" onClick={() => useStore.getState().toggleHiddenUI()}>
          显示界面 H
        </button>
      )}
      <KeyModal open={keyOpen} onClose={closeKey} />
      <ProModal open={proOpen} onClose={closePro} />
    </div>
  );
}
