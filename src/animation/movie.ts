import gsap from 'gsap';
import type { Stage } from '../engine/Stage';
import type { MarketData } from '../data/market';
import { runScreen } from '../data/screener';
import { getEvent } from '../data/events';
import { useStore } from '../store/useStore';
import { audio } from '../audio/AudioEngine';
import { buildNarration, type MovieSubject, type Narration } from './narration';
import { buildStrategyOpt } from '../data/strategyOpt';

interface Cue {
  at: number; // seconds on the 30s master timeline
  run: () => void;
}

/**
 * One-button cinematic director. Every beat is deterministic and drives the
 * same public Stage API that the interactive HUD uses — nothing is pre-rendered.
 */
export class MovieDirector {
  private tl?: gsap.core.Timeline;
  private prog?: gsap.core.Tween;
  private stage: Stage;
  private market: MarketData;
  private subject: MovieSubject | null = null;

  constructor(stage: Stage, market: MarketData) {
    this.stage = stage;
    this.market = market;
  }

  get playing() {
    return !!this.tl;
  }

  play(duration: 15 | 30 | 60 = 30) {
    this.halt();
    const store = useStore.getState();
    // snapshot the locked stock + its AI report before the movie resets the stage
    const subject: MovieSubject | null = store.selected
      ? { stock: store.selected, report: store.analysis }
      : null;
    const narration = subject ? buildNarration(subject) : null;
    this.subject = subject;

    store.closeVerdict();
    store.startMovie(duration);
    store.setMovieProgress(0);
    store.setSubtitle('');
    store.setSceneTitle('');
    store.setShowLogo(false);
    store.setScene('universe');
    // keep the analysis report alive so the movie can narrate it and the kline
    // panel still shows it after the movie ends
    store.selectStock(null, { keepAnalysis: true });
    store.focusSector(null);

    this.stage.setPaused(false);
    this.stage.setScene('universe', { instant: true });
    this.stage.clearSectorFocus();
    this.stage.universe.clearFocus();
    this.stage.setKlineDepth(0);
    this.stage.setKlineXray(0);
    this.stage.setTimelineProgress(0);

    const factor = duration / 30; // 0.5 / 1 / 2
    const cues = this.buildCues(factor, subject, narration);
    const tl = gsap.timeline({ onComplete: () => this.finish() });
    cues.forEach((c) => tl.call(c.run, undefined, Math.max(0, c.at * factor)));
    tl.set({}, {}, duration);
    this.tl = tl;

    const proxy = { p: 0 };
    this.prog = gsap.to(proxy, {
      p: 1,
      duration,
      ease: 'none',
      onUpdate: () => useStore.getState().setMovieProgress(proxy.p),
    });
  }

  /** user pressed pause in movie mode */
  pause() {
    this.stage.setPaused(true);
  }

  resume() {
    this.stage.setPaused(false);
  }

  stop() {
    this.halt();
    const store = useStore.getState();
    store.stopMovie();
    // exiting before the kline cue still restores the narrated stock + report
    if (this.subject && !useStore.getState().selected) {
      store.selectStock(this.subject.stock, { keepAnalysis: true });
    }
    this.subject = null;
    this.stage.setPaused(false);
    this.stage.setKlineDepth(0);
    this.stage.setKlineXray(0);
    this.stage.setTimelineProgress(0);
    this.stage.setScene('command', { instant: false });
    store.setScene('command');
  }

  private halt() {
    this.tl?.kill();
    this.prog?.kill();
    this.tl = undefined;
    this.prog = undefined;
  }

  private finish() {
    this.tl = undefined;
    this.prog = undefined;
    this.subject = null;
    const store = useStore.getState();
    // the movie is over → settle on the best strategy from the K-line + AI report
    const stock = store.selected ?? this.market.stocks[0];
    const report = store.analysis;
    const result = buildStrategyOpt(stock, {
      sourceLabel: report?.sourceLabel,
      periodLabel: report?.periodLabel,
    });
    store.stopMovie();
    store.setMovieProgress(1);
    store.openVerdict(result);
    audio.play('lock');
  }

  private buildCues(factor: number, subject: MovieSubject | null, n: Narration | null): Cue[] {
    const cues: Cue[] = [];
    const store = () => useStore.getState();
    const sub = (s: string) => store().setSubtitle(s);
    const title = (s: string) => store().setSceneTitle(s);
    const push = (at: number, run: () => void) => cues.push({ at, run });
    const semi = this.market.sectors.find((s) => s.key === 'semi') || this.market.sectors[0];
    const subjectStock = subject?.stock ?? null;
    // built-in universe stocks have a real position + sector; live/imported stocks do not
    const inUniverse = !!subjectStock && subjectStock.id !== -1;
    const subjectSector = inUniverse
      ? this.market.sectors.find((s) => s.key === subjectStock!.sectorKey) ?? null
      : null;
    const sectorKey = subjectStock ? subjectSector?.key ?? null : semi.key;

    /* ------------------------------ 0 – 8s -------------------------------- */
    push(0.15, () => {
      title('QUANT UNIVERSE');
      sub(n?.intro ?? '全市场透视引擎 · 量化宇宙');
      audio.play('whoosh');
    });
    push(0.9, () => {
      store().setScene('universe');
      sub(n?.universe ?? '2800 只股票 · 12 个行业 · 同一个引力场');
      audio.play('blast');
    });
    push(2.7, () => sub(n?.universe2 ?? '红涨绿跌 · 每一次明暗都来自可复现的计算'));
    push(4.2, () => {
      this.stage.focusSector(sectorKey);
      store().focusSector(sectorKey);
      sub(n?.sector ?? '行业不是分类，而是引力场');
      audio.play('hover');
    });
    push(6.4, () => {
      if (subjectStock) {
        if (inUniverse) this.stage.universe.focus(subjectStock);
        store().selectStock(subjectStock, { keepAnalysis: true });
        sub(n?.lock ?? `锁定 ${subjectStock.name} ${subjectStock.code}`);
      } else {
        this.stage.universe.focus(semi.leader);
        store().selectStock(semi.leader);
        sub('锁定目标 · 双击进入 K 线维度');
      }
      audio.play('lock');
    });

    /* ------------------------------ 8 – 14s ------------------------------- */
    push(8.2, () => {
      const stock = subjectStock ?? semi.leader;
      this.stage.showStock(stock);
      this.stage.setScene('kline');
      store().selectStock(stock, { keepAnalysis: !!subjectStock });
      store().setScene('kline');
      title('K-LINE DIMENSION');
      sub(n?.kline ?? '每一根 K 线，都是时间留下的切片');
      audio.play('whoosh');
    });
    push(9.5, () => {
      this.stage.setKlineDepth(1);
      sub(n?.depth ?? '2D → 3D：价格、成交量与时间的三重解构');
      audio.play('tick');
    });
    push(11.9, () => {
      this.stage.setKlineXray(1);
      sub(n?.xray ?? '均线 / MACD / RSI / 筹码分布，同屏折叠');
      audio.play('tick');
    });

    /* ------------------------------ 14 – 21s ------------------------------ */
    push(14.1, () => {
      this.stage.setScene('scanner');
      store().setScene('scanner');
      store().focusSector(null);
      title('QUANT SCANNER');
      sub(n?.scanner1 ?? '2800 只股票，一次光束全部扫描');
      audio.play('scan');
    });
    push(15.4, () => {
      const outcome = runScreen(this.market.stocks);
      store().setScreen(outcome);
      this.stage.runScanner(outcome, () => audio.play('lock'));
    });
    push(17.0, () => sub(n?.scanner2 ?? '第一层：成交额 ≥ 3.5 亿 · 流通市值 ≥ 45 亿'));
    push(18.7, () => sub(n?.scanner3 ?? '流动性 → 趋势 → 量能 → 结构，四层过滤'));

    /* ------------------------------ 21 – 26s ------------------------------ */
    push(20.9, () => {
      this.stage.setScene('timeline');
      this.stage.setTimelineProgress(0);
      store().setTm(0, 2015);
      store().setScene('timeline');
      title('TIME MACHINE');
      sub(n?.timeline1 ?? '十年，在一瞬间重播');
      audio.play('whoosh');
    });
    push(22.0, () => {
      this.stage.playTimeline(4.3 * factor);
      sub(n?.timeline2 ?? '2015 杠杆牛 → 2016 熔断 → 2020 疫情 → 2024 结构行情');
      audio.play('tick');
    });

    /* ------------------------------ 26 – 30s ------------------------------ */
    push(26.2, () => {
      this.stage.setScene('event');
      store().setScene('event');
      this.stage.showEvent(getEvent('ai'));
      store().setEventId('ai');
      title('EVENT PROPAGATION');
      sub(n?.event1 ?? '一个事件，如何穿透整条产业链');
      audio.play('shock');
    });
    push(27.4, () => sub(n?.event2 ?? '宏观 → 行业 → 产业链 → 公司'));
    push(28.7, () => {
      this.stage.setScene('command');
      store().setScene('command');
      title('QUANT UNIVERSE');
      sub(n?.final ?? '数据是模拟的，视觉不是');
      audio.play('success');
    });

    /* --------------------- extended cut (only used at 60s) ---------------- */
    if (factor > 1.5) {
      const fallback = [
        '深空蓝是底色，冰蓝是数据，金色是涨停',
        '透视模式：看见价格背后的结构',
        '扫描矩阵 · 5600 个实例一次绘制',
        '只留下 8 个候选，等待人工确认',
        '回测信号在收盘，成交在次日开盘，含 0.08% 手续费',
        '没有未来函数 · 净值与回撤同步生长',
        '冲击波：宏观 → 行业 → 产业链 → 公司',
        '事实 / 预设 / 假设，三层分离',
        '这不是行情软件，而是一台量化超级计算机',
      ];
      const times = [3.4, 12.4, 16.6, 19.8, 24.6, 25.6, 28.2, 29.3, 30.4];
      times.forEach((at, i) => push(at, () => sub(n?.extras[i] ?? fallback[i])));
    }

    cues.sort((a, b) => a.at - b.at);
    return cues;
  }
}
