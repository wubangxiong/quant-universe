import * as THREE from 'three';
import gsap from 'gsap';
import type { BacktestResult, IndexBar } from '../data/timeMachine';

const WIDTH = 62;
const Y_TOP = 9.5;
const Y_BOTTOM = -1.5;
const VOL_BASE = -4.6;
const VOL_TOP = -8.2;
const EQ_BOTTOM = -9.6;
const EQ_TOP = -12.8;
const DD_BASE = -14.4;

/**
 * Ten-year time machine: the index tape grows in seconds, with the dual-MA
 * strategy equity, benchmark equity and drawdown drawn in real time.
 */
export class TimeMachineScene {
  group = new THREE.Group();
  private bars: IndexBar[];
  private points: BacktestResult['points'];
  private n: number;
  private xOf: (i: number) => number;
  private yPrice: (v: number) => number;
  private yEq: (v: number) => number;
  private yDd: (v: number) => number;

  private priceLine!: THREE.Line;
  private strategyLine!: THREE.Line;
  private benchLine!: THREE.Line;
  private ddLine!: THREE.Line;
  private volBars!: THREE.InstancedMesh;
  private cursor!: THREE.Mesh;
  private cursorGlow!: THREE.Mesh;
  private head!: THREE.Mesh;
  private grid!: THREE.Group;

  private tween?: gsap.core.Tween;
  private state = { p: 0 };
  progress = 0;
  year = 2015;
  shock = 0;
  onProgress?: (p: number, year: number) => void;

  constructor(bars: IndexBar[], bt: BacktestResult) {
    this.group.visible = false;
    this.bars = bars;
    this.points = bt.points;
    this.n = bars.length;

    let lo = Infinity;
    let hi = -Infinity;
    let vmax = 0;
    bars.forEach((b) => {
      lo = Math.min(lo, b.l);
      hi = Math.max(hi, b.h);
      vmax = Math.max(vmax, b.v);
    });
    const pad = (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;

    let eqLo = Infinity;
    let eqHi = -Infinity;
    bt.points.forEach((p) => {
      eqLo = Math.min(eqLo, p.strategy, p.benchmark);
      eqHi = Math.max(eqHi, p.strategy, p.benchmark);
    });
    const eqPad = (eqHi - eqLo) * 0.08 || 0.1;

    this.xOf = (i) => -WIDTH / 2 + (i / (this.n - 1)) * WIDTH;
    this.yPrice = (v) => Y_BOTTOM + ((v - lo) / (hi - lo)) * (Y_TOP - Y_BOTTOM);
    this.yEq = (v) =>
      EQ_BOTTOM + ((v - (eqLo - eqPad)) / (eqHi + eqPad - (eqLo - eqPad))) * (EQ_TOP - EQ_BOTTOM);
    this.yDd = (v) => DD_BASE + Math.max(-3.4, v * 6.2);

    this.buildGrid();
    this.buildTape(vmax);
    this.buildEquity();
    this.buildCursor();
    this.setProgress(0);
  }

  private buildGrid() {
    this.grid = new THREE.Group();
    const pts: number[] = [];
    for (let g = 0; g <= 5; g++) {
      const y = Y_BOTTOM + (g / 5) * (Y_TOP - Y_BOTTOM);
      pts.push(-WIDTH / 2 - 2, y, -1, WIDTH / 2 + 2, y, -1);
    }
    // year dividers
    const seen = new Set<number>();
    this.bars.forEach((b, i) => {
      const y = Number(b.date.slice(0, 4));
      if (!seen.has(y)) {
        seen.add(y);
        const x = this.xOf(i);
        pts.push(x, Y_BOTTOM - 0.4, -1, x, DD_BASE - 0.5, -1);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x0e2c44,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.grid.add(new THREE.LineSegments(geo, mat));
    this.group.add(this.grid);
  }

  private makeTapeLine(yOf: (v: number) => number, color: number, opacity: number) {
    const pos = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) {
      pos[i * 3] = this.xOf(i);
      pos[i * 3 + 1] = yOf(this.bars[i].c);
      pos[i * 3 + 2] = 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setDrawRange(0, 0);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geo, mat);
    this.group.add(line);
    return line;
  }

  private buildTape(vmax: number) {
    this.priceLine = this.makeTapeLine((v) => v, 0x00e5ff, 0.95);
    // price line uses precomputed y
    const attr = this.priceLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.n; i++) attr.setY(i, this.yPrice(this.bars[i].c));
    attr.needsUpdate = true;

    const volGeo = new THREE.BoxGeometry(0.028, 1, 0.12);
    const volMat = new THREE.MeshBasicMaterial({
      color: 0x1b6f8c,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.volBars = new THREE.InstancedMesh(volGeo, volMat, this.n);
    this.volBars.frustumCulled = false;
    this.volBars.count = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < this.n; i++) {
      const h = (this.bars[i].v / vmax) * (VOL_BASE - VOL_TOP);
      s.set(1, Math.max(0.02, h), 1);
      v.set(this.xOf(i), VOL_BASE - h / 2, -0.2);
      m.compose(v, q, s);
      this.volBars.setMatrixAt(i, m);
    }
    this.volBars.instanceMatrix.needsUpdate = true;
    this.group.add(this.volBars);

    // moving "head" — glowing price dot
    this.head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x9ff6ff }),
    );
    this.group.add(this.head);
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.head.add(halo);
  }

  private buildEquity() {
    const makeLine = (get: (i: number) => number, color: number, opacity: number) => {
      const pos = new Float32Array(this.points.length * 3);
      for (let i = 0; i < this.points.length; i++) {
        pos[i * 3] = this.xOf(i + 1);
        pos[i * 3 + 1] = get(i);
        pos[i * 3 + 2] = 1.2;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setDrawRange(0, 0);
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      this.group.add(line);
      return line;
    };
    this.benchLine = makeLine((i) => this.yEq(this.points[i].benchmark), 0x3d7f99, 0.55);
    this.strategyLine = makeLine((i) => this.yEq(this.points[i].strategy), 0xffd166, 0.95);
    this.ddLine = makeLine((i) => this.yDd(this.points[i].drawdown), 0xff304f, 0.55);
  }

  private buildCursor() {
    this.cursor = new THREE.Mesh(
      new THREE.PlaneGeometry(0.05, Y_TOP - DD_BASE + 1.6),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.cursor.position.z = 0.6;
    this.group.add(this.cursor);
    this.cursorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, Y_TOP - DD_BASE + 1.6),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.cursor.add(this.cursorGlow);
  }

  setProgress(p: number) {
    this.progress = Math.max(0, Math.min(1, p));
    const count = Math.max(2, Math.round(this.progress * (this.n - 1)));
    this.priceLine.geometry.setDrawRange(0, count);
    this.volBars.count = count;
    const eqCount = Math.max(2, Math.min(this.points.length, count - 1));
    this.strategyLine.geometry.setDrawRange(0, eqCount);
    this.benchLine.geometry.setDrawRange(0, eqCount);
    this.ddLine.geometry.setDrawRange(0, eqCount);

    const i = Math.min(this.n - 1, count - 1);
    const x = this.xOf(i);
    const y = this.yPrice(this.bars[i].c);
    this.head.position.set(x, y, 0.3);
    this.cursor.position.x = x;
    this.year = Number(this.bars[i].date.slice(0, 4));

    const prev = this.bars[Math.max(0, i - 1)].c;
    this.shock = Math.min(1, Math.abs(this.bars[i].c / prev - 1) / 0.03);
    this.onProgress?.(this.progress, this.year);
  }

  play(duration = 7, onDone?: () => void) {
    this.tween?.kill();
    this.state.p = 0;
    this.setProgress(0);
    this.tween = gsap.to(this.state, {
      p: 1,
      duration,
      ease: 'none',
      onUpdate: () => this.setProgress(this.state.p),
      onComplete: () => onDone && onDone(),
    });
  }

  stop() {
    this.tween?.kill();
    this.tween = undefined;
  }

  setOpacity(v: number) {
    this.group.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && 'opacity' in mat) {
        const ud = mat.userData as { base?: number };
        if (ud.base === undefined) ud.base = (mat as THREE.Material & { opacity: number }).opacity;
        gsap.to(mat, { opacity: (ud.base ?? 1) * v, duration: 0.4 });
      }
    });
    this.group.visible = v > 0.01;
  }

  update(dt: number, t: number) {
    if (!this.group.visible) return;
    const pulse = 1 + Math.sin(t * 5) * 0.12;
    this.head.scale.setScalar(pulse);
    this.cursorGlow.scale.x = 1 + Math.sin(t * 3) * 0.3;
    void dt;
  }
}
