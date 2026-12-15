import { create } from 'zustand';
import type { Stock } from '../data/market';
import type { ScreenOutcome } from '../data/screener';
import type { KlineInfo } from '../engine/KlineScene';
import type { DataMode } from '../data/importData';
import type { Period, RemoteQuote, RemoteSource } from '../data/remote';
import type { AnalysisReport } from '../data/analyzer';
import type { StrategyOptResult } from '../data/strategyOpt';
import { loadDeepSeekKey, loadDeepSeekModel, saveDeepSeekKey, saveDeepSeekModel } from '../data/deepseek';

export type SceneKey = 'universe' | 'kline' | 'scanner' | 'timeline' | 'event' | 'command';
export type Quality = 'low' | 'medium' | 'high' | 'cinema';
export type Ratio = '16:9' | '9:16' | '1:1';
export type EntryMode = 'symbol' | 'market';

export const SCENE_META: { key: SceneKey; no: string; zh: string; en: string }[] = [
  { key: 'universe', no: '01', zh: '全市场量化宇宙', en: 'MARKET UNIVERSE' },
  { key: 'kline', no: '02', zh: 'K线空间解构', en: 'K-LINE DIMENSION' },
  { key: 'scanner', no: '03', zh: '全市场极速扫描', en: 'QUANT SCANNER' },
  { key: 'timeline', no: '04', zh: '十年行情时间机器', en: 'TIME MACHINE' },
  { key: 'event', no: '05', zh: '事件蝴蝶效应', en: 'EVENT PROPAGATION' },
  { key: 'command', no: '06', zh: '量化超级终端', en: 'COMMAND CENTER' },
];

interface AppState {
  scene: SceneKey;
  setScene: (s: SceneKey) => void;

  selected: Stock | null;
  selectStock: (s: Stock | null, opts?: { keepAnalysis?: boolean }) => void;

  klineInfo: KlineInfo | null;
  setKlineInfo: (info: KlineInfo | null) => void;

  dataMode: DataMode;
  imported: Stock | null;
  importStock: (stock: Stock) => void;
  resetData: () => void;

  remote: { source: RemoteSource; symbol: string; name: string; period: Period; quote: RemoteQuote | null } | null;
  remoteLoading: boolean;
  remoteError: string;
  setRemoteLoading: (v: boolean) => void;
  setRemoteError: (v: string) => void;
  applyRemote: (
    stock: Stock,
    meta: { source: RemoteSource; symbol: string; name: string; period: Period; quote: RemoteQuote | null },
  ) => void;

  sectorFocus: string | null;
  focusSector: (key: string | null) => void;

  screen: ScreenOutcome | null;
  setScreen: (o: ScreenOutcome | null) => void;
  screenRunId: number;
  requestScreen: () => void;

  eventId: string;
  setEventId: (id: string) => void;

  tmProgress: number;
  tmYear: number;
  setTm: (progress: number, year: number) => void;
  speed: number;
  setSpeed: (v: number) => void;

  movie: boolean;
  moviePaused: boolean;
  ratio: Ratio;
  quality: Quality;
  sound: boolean;
  subtitles: boolean;
  hiddenUI: boolean;
  showLogo: boolean;
  subtitle: string;
  sceneTitle: string;
  movieProgress: number;
  duration: 15 | 30 | 60;
  blackout: boolean;

  startMovie: (duration?: 15 | 30 | 60) => void;
  stopMovie: () => void;
  togglePauseMovie: () => void;
  setRatio: (r: Ratio) => void;
  cycleRatio: () => void;
  setQuality: (q: Quality) => void;
  toggleSound: () => void;
  toggleSubtitles: () => void;
  toggleHiddenUI: () => void;
  setSubtitle: (s: string) => void;
  setSceneTitle: (s: string) => void;
  setMovieProgress: (v: number) => void;
  setBlackout: (v: boolean) => void;
  setShowLogo: (v: boolean) => void;
  setMoviePaused: (v: boolean) => void;

  log: string[];
  pushLog: (s: string) => void;

  /* ---- entry gate (指定标的 / 全市场扫描) ---- */
  entered: boolean;
  entryMode: EntryMode | null;
  setEntered: (v: boolean) => void;
  setEntryMode: (m: EntryMode | null) => void;

  /* ---- DeepSeek ---- */
  apiKey: string;
  apiModel: string;
  setApiKey: (key: string) => void;
  setApiModel: (model: string) => void;

  /* ---- analysis pipeline ---- */
  analysis: AnalysisReport | null;
  analysisStep: number;
  analysisBusy: boolean;
  analysisRequirement: string;
  setAnalysis: (r: AnalysisReport | null) => void;
  setAnalysisStep: (step: number) => void;
  setAnalysisBusy: (v: boolean) => void;
  setAnalysisRequirement: (v: string) => void;

  /* ---- post-movie strategy verdict modal ---- */
  verdict: StrategyOptResult | null;
  openVerdict: (result: StrategyOptResult) => void;
  closeVerdict: () => void;
}

const LOG_SEED = [
  'ENGINE  ·  WebGL2 context online',
  'DATA    ·  deterministic seed 20261213',
  'DATA    ·  2800 symbols / 12 sectors / 180 bars',
  'ENGINE  ·  worker pipeline idle',
  'INDIC.  ·  MA MACD RSI BOLL ready',
];

export const useStore = create<AppState>((set, get) => ({
  scene: 'universe',
  setScene: (scene) => set({ scene }),

  selected: null,
  selectStock: (selected, opts) =>
    set((s) => ({
      selected,
      // a new selection invalidates any previous AI report (unless the movie keeps it)
      ...(opts?.keepAnalysis ? {} : { analysis: null, analysisStep: -1, verdict: null }),
      // picking a built-in stock drops any previous live/imported override
      ...(selected && selected.id !== -1 ? { remote: null, dataMode: s.dataMode === 'LIVE' ? 'DEMO' : s.dataMode } : {}),
    })),

  klineInfo: null,
  setKlineInfo: (klineInfo) => set({ klineInfo }),

  dataMode: 'DEMO',
  imported: null,
  importStock: (imported) => set({ imported, dataMode: 'HISTORY', selected: imported, verdict: null }),
  resetData: () =>
    set((s) => ({
      imported: null,
      dataMode: 'DEMO',
      remote: null,
      remoteError: '',
      verdict: null,
      selected: s.selected?.id === -1 ? null : s.selected,
    })),

  remote: null,
  remoteLoading: false,
  remoteError: '',
  setRemoteLoading: (remoteLoading) => set({ remoteLoading }),
  setRemoteError: (remoteError) => set({ remoteError }),
  applyRemote: (stock, remote) =>
    set({ remote, selected: stock, dataMode: 'LIVE', remoteError: '', remoteLoading: false, analysis: null, analysisStep: -1, verdict: null }),

  sectorFocus: null,
  focusSector: (sectorFocus) => set({ sectorFocus }),

  screen: null,
  setScreen: (screen) => set({ screen }),
  screenRunId: 0,
  requestScreen: () => set((s) => ({ screenRunId: s.screenRunId + 1 })),

  eventId: 'ai',
  setEventId: (eventId) => set({ eventId }),

  tmProgress: 0,
  tmYear: 2015,
  setTm: (tmProgress, tmYear) => set({ tmProgress, tmYear }),
  speed: 10,
  setSpeed: (speed) => set({ speed }),

  movie: false,
  moviePaused: false,
  ratio: '16:9',
  quality: 'high',
  sound: true,
  subtitles: true,
  hiddenUI: false,
  showLogo: false,
  subtitle: '',
  sceneTitle: '',
  movieProgress: 0,
  duration: 30,
  blackout: false,

  startMovie: (duration = 30) =>
    set({
      movie: true,
      moviePaused: false,
      duration,
      blackout: false,
      showLogo: false,
      hiddenUI: false,
    }),
  stopMovie: () =>
    set({
      movie: false,
      moviePaused: false,
      subtitle: '',
      sceneTitle: '',
      blackout: false,
      showLogo: false,
      movieProgress: 0,
    }),
  togglePauseMovie: () => set((s) => ({ moviePaused: !s.moviePaused })),
  setRatio: (ratio) => set({ ratio }),
  cycleRatio: () => {
    const order: Ratio[] = ['16:9', '9:16', '1:1'];
    const i = order.indexOf(get().ratio);
    set({ ratio: order[(i + 1) % order.length] });
  },
  setQuality: (quality) => set({ quality }),
  toggleSound: () => set((s) => ({ sound: !s.sound })),
  toggleSubtitles: () => set((s) => ({ subtitles: !s.subtitles })),
  toggleHiddenUI: () => set((s) => ({ hiddenUI: !s.hiddenUI })),
  setSubtitle: (subtitle) => set({ subtitle }),
  setSceneTitle: (sceneTitle) => set({ sceneTitle }),
  setMovieProgress: (movieProgress) => set({ movieProgress }),
  setBlackout: (blackout) => set({ blackout }),
  setShowLogo: (showLogo) => set({ showLogo }),
  setMoviePaused: (moviePaused) => set({ moviePaused }),

  log: LOG_SEED,
  pushLog: (s) =>
    set((state) => ({
      log: [...state.log.slice(-7), s],
    })),

  entered: false,
  entryMode: null,
  setEntered: (entered) => set({ entered }),
  setEntryMode: (entryMode) => set({ entryMode }),

  apiKey: loadDeepSeekKey(),
  apiModel: loadDeepSeekModel(),
  setApiKey: (apiKey) => {
    saveDeepSeekKey(apiKey);
    set({ apiKey });
  },
  setApiModel: (apiModel) => {
    saveDeepSeekModel(apiModel);
    set({ apiModel });
  },

  analysis: null,
  analysisStep: -1,
  analysisBusy: false,
  analysisRequirement: '以波段交易视角，评估未来 5 个交易日的风险收益比，优先控制回撤。',
  setAnalysis: (analysis) => set({ analysis }),
  setAnalysisStep: (analysisStep) => set({ analysisStep }),
  setAnalysisBusy: (analysisBusy) => set({ analysisBusy }),
  setAnalysisRequirement: (analysisRequirement) => set({ analysisRequirement }),

  verdict: null,
  openVerdict: (verdict) => set({ verdict }),
  closeVerdict: () => set({ verdict: null }),
}));
