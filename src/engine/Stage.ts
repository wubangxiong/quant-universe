import * as THREE from 'three';
import gsap from 'gsap';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { MarketData, Stock } from '../data/market';
import type { MarketEvent } from '../data/events';
import type { ScreenOutcome } from '../data/screener';
import { getTimeMachine } from '../data/timeMachine';
import { UniverseScene } from './UniverseScene';
import { KlineScene, type KlineInfo } from './KlineScene';
import { ScannerScene } from './ScannerScene';
import { TimeMachineScene } from './TimeMachineScene';
import { EventScene } from './EventScene';
import type { SceneKey, Quality } from '../store/useStore';

export interface StageCallbacks {
  onSelectStock?: (s: Stock | null) => void;
  onOpenKline?: (s: Stock) => void;
  onSectorClick?: (key: string) => void;
  onKlineInfo?: (info: KlineInfo | null) => void;
  onTmProgress?: (p: number, year: number) => void;
}

interface FrameCfg {
  target: [number, number, number];
  width: number;
  height: number;
  fov: number;
  elevation: number;
  azimuth: number;
  pad: number;
}

interface CamState {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  fov: number;
}

/** camera framing presets — width/height are the world extents that must stay visible */
const FRAMES: Record<'universe' | 'kline' | 'scanner' | 'timeline' | 'event' | 'command', FrameCfg> = {
  universe: { target: [0, 2.5, 0], width: 76, height: 66, fov: 48, elevation: 0.3, azimuth: 0, pad: 1.04 },
  kline: { target: [0, -1, 0], width: 64, height: 43, fov: 46, elevation: 0.07, azimuth: 0, pad: 1.05 },
  scanner: { target: [0, 0, 0], width: 47, height: 35, fov: 50, elevation: 0.02, azimuth: 0, pad: 1.05 },
  timeline: { target: [0, -2.6, 0], width: 70, height: 46, fov: 44, elevation: 0.05, azimuth: 0, pad: 1.05 },
  event: { target: [0, -0.8, -7], width: 61, height: 43, fov: 50, elevation: 0.33, azimuth: 0.2, pad: 1.06 },
  command: { target: [0, 2, 0], width: 90, height: 62, fov: 46, elevation: 0.34, azimuth: 0.05, pad: 1.04 },
};

const QUALITY_TABLE: Record<Quality, { dpr: number; bloom: number; radius: number; threshold: number }> = {
  low: { dpr: 1, bloom: 0.55, radius: 0.4, threshold: 0.3 },
  medium: { dpr: 1.35, bloom: 0.82, radius: 0.55, threshold: 0.26 },
  high: { dpr: 2, bloom: 1.08, radius: 0.68, threshold: 0.22 },
  cinema: { dpr: 2.5, bloom: 1.34, radius: 0.8, threshold: 0.2 },
};

function engineKey(key: SceneKey): keyof typeof FRAMES {
  return key === 'command' ? 'command' : key;
}

/**
 * Rendering hub: one WebGL context, five co-resident scene graphs, a shared
 * orbit rig, bloom post-processing, raycaster picking and quality scaling.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;

  readonly universe: UniverseScene;
  readonly kline = new KlineScene();
  readonly scanner: ScannerScene;
  readonly timeline: TimeMachineScene;
  readonly event: EventScene;

  private market: MarketData;
  private cb: StageCallbacks;
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;

  private raf = 0;
  private running = false;
  private last = 0;
  private elapsed = 0;
  private paused = false;
  private sceneKey: SceneKey = 'universe';
  private customFrame: FrameCfg | null = null;

  private cam: CamState;
  private pointer = new THREE.Vector2();
  private parallax = new THREE.Vector2();
  private pointerTarget = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private hoverTime = 0;

  private quality: Quality = 'high';
  private dpr = 2;
  private width = 1;
  private height = 1;

  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsCooldown = 2;

  private disposed = false;

  constructor(
    container: HTMLElement,
    universeLayer: HTMLElement,
    eventLayer: HTMLElement,
    market: MarketData,
    cb: StageCallbacks = {},
  ) {
    this.container = container;
    this.market = market;
    this.cb = cb;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setClearColor(0x020408, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'stage-canvas';
    container.appendChild(this.canvas);

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 800);
    this.camera.position.set(0, 18, 108);

    /* ------------------------------- lights ------------------------------- */
    this.scene.add(new THREE.AmbientLight(0x8fb6c9, 0.62));
    const key = new THREE.DirectionalLight(0xbfeaff, 1.35);
    key.position.set(16, 26, 34);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x00b4d8, 0.75);
    rim.position.set(-24, -12, -30);
    this.scene.add(rim);

    /* ------------------------------- scenes ------------------------------- */
    this.universe = new UniverseScene(market, universeLayer, (k) => this.cb.onSectorClick?.(k));
    this.scanner = new ScannerScene(market.stocks);
    const tm = getTimeMachine();
    this.timeline = new TimeMachineScene(tm.bars, tm.bt);
    this.timeline.onProgress = (p, year) => this.cb.onTmProgress?.(p, year);
    this.event = new EventScene(eventLayer);

    this.scene.add(this.universe.group);
    this.scene.add(this.kline.group);
    this.scene.add(this.scanner.group);
    this.scene.add(this.timeline.group);
    this.scene.add(this.event.group);

    /* ---------------------------- postprocess ----------------------------- */
    const q = QUALITY_TABLE[this.quality];
    this.dpr = Math.min(window.devicePixelRatio || 1, q.dpr);
    this.renderer.setPixelRatio(this.dpr);
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(this.dpr);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), q.bloom, q.radius, q.threshold);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.universe.setPixelRatio(this.dpr);

    /* ----------------------------- interaction ---------------------------- */
    this.raycaster.params.Points = { threshold: 1.6 };
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('dblclick', this.onDblClick);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.width = Math.max(1, container.clientWidth);
    this.height = Math.max(1, container.clientHeight);
    this.resize(this.width, this.height);

    this.cam = this.stateFor('universe');
    this.applyCamera();
  }

  /* ---------------------------------------------------------------------- */
  /* camera                                                                 */
  /* ---------------------------------------------------------------------- */

  private fitDistance(f: FrameCfg): number {
    const aspect = this.width / this.height;
    const vf = (f.fov * Math.PI) / 180;
    const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
    const dV = f.height / 2 / Math.tan(vf / 2);
    const dH = f.width / 2 / Math.tan(hf / 2);
    return Math.max(dV, dH) * f.pad;
  }

  private stateFor(key: keyof typeof FRAMES, frame: FrameCfg = FRAMES[key]): CamState {
    const dist = this.fitDistance(frame);
    const ce = Math.cos(frame.elevation);
    const dir = new THREE.Vector3(
      Math.sin(frame.azimuth) * ce,
      Math.sin(frame.elevation),
      Math.cos(frame.azimuth) * ce,
    );
    const t = frame.target;
    return {
      x: t[0] + dir.x * dist,
      y: t[1] + dir.y * dist,
      z: t[2] + dir.z * dist,
      tx: t[0],
      ty: t[1],
      tz: t[2],
      fov: frame.fov,
    };
  }

  private flyTo(state: CamState, duration: number, ease = 'power3.inOut') {
    gsap.killTweensOf(this.cam);
    if (duration <= 0.001) {
      Object.assign(this.cam, state);
      this.applyCamera();
      return;
    }
    gsap.to(this.cam, { ...state, duration, ease });
  }

  private applyCamera() {
    const c = this.cam;
    const amt = this.sceneKey === 'universe' || this.sceneKey === 'command' ? 1 : 0.32;
    this.camera.position.set(
      c.x + this.parallax.x * 2.8 * amt,
      c.y - this.parallax.y * 1.8 * amt,
      c.z,
    );
    this.camera.lookAt(c.tx, c.ty, c.tz);
    if (Math.abs(this.camera.fov - c.fov) > 0.002) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* scene switching                                                        */
  /* ---------------------------------------------------------------------- */

  setScene(key: SceneKey, opts: { instant?: boolean } = {}) {
    const prev = this.sceneKey;
    this.sceneKey = key;
    this.customFrame = null;
    const instant = !!opts.instant;
    const dur = instant ? 0 : 1.35;

    this.universe.setOpacity(key === 'universe' || key === 'command' ? 1 : 0);
    this.kline.setOpacity(key === 'kline' ? 1 : 0);
    this.scanner.setOpacity(key === 'scanner' ? 1 : 0);
    this.timeline.setOpacity(key === 'timeline' ? 1 : 0);
    this.event.setOpacity(key === 'event' ? 1 : 0);

    if (key === 'universe' && prev !== 'universe' && !instant) {
      this.universe.snapFormed();
    }
    if (key === 'universe' && instant) {
      this.universe.snapFormed();
    }

    this.flyTo(this.stateFor(engineKey(key)), dur);
  }

  /** focus the camera on one sector cluster */
  focusSector(sectorKey: string | null) {
    if (!sectorKey) {
      this.customFrame = null;
      this.flyTo(this.stateFor(engineKey(this.sceneKey)), 1.1);
      return;
    }
    const sec = this.market.sectors.find((s) => s.key === sectorKey);
    if (!sec) return;
    const frame: FrameCfg = {
      target: [sec.anchor[0], sec.anchor[1], sec.anchor[2]],
      width: 26,
      height: 22,
      fov: 46,
      elevation: 0.16,
      azimuth: 0.34,
      pad: 1.12,
    };
    this.customFrame = frame;
    this.flyTo(this.stateFor(engineKey(this.sceneKey), frame), 1.25);
  }

  clearSectorFocus() {
    this.focusSector(null);
  }

  /* ---------------------------------------------------------------------- */
  /* lifecycle                                                              */
  /* ---------------------------------------------------------------------- */

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();

    // cinematic entry: camera starts inside the debris cloud, pulls back
    const end = this.stateFor('universe');
    this.cam = { ...end, x: end.x * 0.16, y: end.y * 0.16, z: end.z * 0.16 };
    this.applyCamera();
    this.universe.playIntro();
    this.flyTo(end, 3.6, 'power3.inOut');
    gsap.delayedCall(0.05, () => undefined);

    this.raf = requestAnimationFrame(this.tick);
  }

  setPaused(v: boolean) {
    this.paused = v;
    if (v) gsap.globalTimeline.pause();
    else gsap.globalTimeline.resume();
  }

  setQuality(q: Quality) {
    this.quality = q;
    const t = QUALITY_TABLE[q];
    this.dpr = Math.min(window.devicePixelRatio || 1, t.dpr);
    this.renderer.setPixelRatio(this.dpr);
    this.composer.setPixelRatio(this.dpr);
    this.bloom.strength = t.bloom;
    this.bloom.radius = t.radius;
    this.bloom.threshold = t.threshold;
    this.universe.setPixelRatio(this.dpr);
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.running) {
      const frame = this.customFrame;
      const state = frame
        ? this.stateFor(engineKey(this.sceneKey), frame)
        : this.stateFor(engineKey(this.sceneKey));
      this.flyTo(state, 0.4);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    gsap.killTweensOf(this.cam);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('dblclick', this.onDblClick);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);

    const disposeNode = (o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    };
    [this.universe.group, this.kline.group, this.scanner.group, this.timeline.group, this.event.group].forEach(
      (g) => g.traverse(disposeNode),
    );
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  /* ---------------------------------------------------------------------- */
  /* public scene controls                                                  */
  /* ---------------------------------------------------------------------- */

  showStock(stock: Stock) {
    this.kline.build(stock);
    this.kline.setDepth(0, true);
    this.kline.setXray(0, true);
    this.kline.setOpacity(0);
    this.cb.onKlineInfo?.(this.kline.info);
  }

  setKlineDepth(p: number) {
    this.kline.setDepth(p);
  }

  setKlineXray(p: number) {
    this.kline.setXray(p);
  }

  runScanner(outcome: ScreenOutcome, onLocked?: () => void) {
    const indices = outcome.picks.map((p) => p.stock.id);
    this.scanner.play(() => {
      this.scanner.applySelection(indices);
      onLocked?.();
    });
  }

  playTimeline(duration = 7, onDone?: () => void) {
    this.timeline.play(duration, onDone);
  }

  setTimelineProgress(p: number) {
    this.timeline.stop();
    this.timeline.setProgress(p);
  }

  showEvent(evt: MarketEvent) {
    this.event.build(evt);
  }

  focusEventNode(id: string | null) {
    this.event.focusNode(id);
  }

  /* ---------------------------------------------------------------------- */
  /* picking                                                                */
  /* ---------------------------------------------------------------------- */

  private setPointer(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -((e.clientY - r.top) / Math.max(1, r.height)) * 2 + 1);
  }

  private pickStock(e: MouseEvent): Stock | null {
    if (this.sceneKey !== 'universe' && this.sceneKey !== 'command') return null;
    if (!this.universe.group.visible) return null;
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.universe.points, false);
    if (!hits.length) return null;
    const idx = hits[0].index;
    if (idx === undefined) return null;
    return this.market.stocks[idx] || null;
  }

  private onClick = (e: MouseEvent) => {
    const stock = this.pickStock(e);
    if (this.sceneKey === 'universe' || this.sceneKey === 'command') {
      if (stock) {
        this.universe.focus(stock);
        this.cb.onSelectStock?.(stock);
      } else {
        this.universe.clearFocus();
        this.cb.onSelectStock?.(null);
      }
      return;
    }
    if (this.sceneKey === 'event') {
      this.setPointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const id = this.event.pick(this.raycaster);
      if (id) this.event.focusNode(id);
    }
  };

  private onDblClick = (e: MouseEvent) => {
    const stock = this.pickStock(e);
    if (stock) this.cb.onOpenKline?.(stock);
  };

  private onPointerMove = (e: PointerEvent) => {
    this.pointerTarget.set(
      (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1,
    );
    const now = performance.now();
    if (now - this.hoverTime < 90) return;
    this.hoverTime = now;
    if (this.sceneKey === 'universe' || this.sceneKey === 'command') {
      this.canvas.style.cursor = this.pickStock(e) ? 'pointer' : 'grab';
    } else {
      this.canvas.style.cursor = 'default';
    }
  };

  private onPointerLeave = () => {
    this.pointerTarget.set(0, 0);
    this.canvas.style.cursor = 'default';
  };

  /* ---------------------------------------------------------------------- */
  /* frame loop                                                             */
  /* ---------------------------------------------------------------------- */

  private tick = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);

    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);

    if (!this.paused) this.elapsed += dt;
    const t = this.elapsed;

    this.parallax.lerp(this.pointerTarget, Math.min(1, dt * 2.6));
    this.applyCamera();

    this.universe.update(dt, t, this.camera, this.width, this.height, 1);
    this.kline.update(dt);
    this.scanner.update(dt, t);
    this.timeline.update(dt, t);
    this.event.update(dt, t, this.camera, this.width, this.height);

    this.composer.render();

    /* adaptive resolution: drop DPR if the frame budget is repeatedly missed */
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum > 1.8) {
      const fps = this.fpsFrames / this.fpsAccum;
      this.fpsCooldown -= this.fpsAccum;
      if (fps < 42 && this.dpr > 1 && this.fpsCooldown <= 0) {
        this.dpr = Math.max(1, this.dpr * 0.86);
        this.renderer.setPixelRatio(this.dpr);
        this.composer.setPixelRatio(this.dpr);
        this.universe.setPixelRatio(this.dpr);
        this.fpsCooldown = 2.5;
      }
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  };
}
