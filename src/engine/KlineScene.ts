import * as THREE from 'three';
import gsap from 'gsap';
import type { Stock } from '../data/market';
import { boll, macd, rsi, sma, volumeProfile } from '../data/indicators';

const MAX_BARS = 240;
const MIN_BARS = 96;
const SPACING = 0.56;
const VIEW_WIDTH = 96 * SPACING; // 视口内容宽度保持恒定，根数越多间距越密

export interface KlineInfo {
  code: string;
  name: string;
  min: number;
  max: number;
  last: number;
  pct: number;
  ma5: number;
  ma20: number;
  ma60: number;
  rsi: number;
  macd: number;
  dif: number;
  dea: number;
  volumeRatio: number;
  profileEstimate: true;
}

/**
 * K-line dimension: 2D candlesticks extruded into 3D, with volume plane,
 * MA light ribbons, bollinger shell and an estimated volume-by-price ridge.
 */
export class KlineScene {
  group = new THREE.Group();
  private body!: THREE.InstancedMesh;
  private wick!: THREE.InstancedMesh;
  private volBars!: THREE.InstancedMesh;
  private bodyMat!: THREE.MeshStandardMaterial;
  private wickMat!: THREE.MeshStandardMaterial;
  private volMat!: THREE.MeshStandardMaterial;
  private maLines: THREE.Line[] = [];
  private bollMesh?: THREE.Mesh;
  private profile?: THREE.InstancedMesh;
  private gridGroup = new THREE.Group();
  private priceLine!: THREE.Line;
  private backdrop!: THREE.Mesh;
  private rows: {
    x: number;
    o: number;
    h: number;
    l: number;
    c: number;
    v: number;
    yO: number;
    yC: number;
    yH: number;
    yL: number;
  }[] = [];
  private maxV = 1;
  private yScale = 1;
  private mid = 0;
  private spacing = SPACING;
  depth = 0;
  xray = 0;
  info: KlineInfo | null = null;

  constructor() {
    this.group.visible = false;
  }

  private disposeGroup() {
    const kill: THREE.Object3D[] = [];
    this.group.traverse((o) => {
      if (o !== this.group) kill.push(o);
    });
    kill.forEach((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as unknown as { material?: THREE.Material | THREE.Material[] }).material;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
      this.group.remove(o);
    });
    this.maLines = [];
    this.bollMesh = undefined;
    this.profile = undefined;
  }

  build(stock: Stock) {
    this.disposeGroup();
    this.rows = [];
    this.group.visible = true;

    const h = stock.hist;
    const total = h.c.length;
    const windowBars = Math.min(MAX_BARS, Math.max(MIN_BARS, total - 60));
    const from = Math.max(60, total - windowBars);
    const count = total - from;
    this.spacing = Math.min(SPACING, VIEW_WIDTH / Math.max(1, count));

    let min = Infinity;
    let max = -Infinity;
    let maxV = 0;
    for (let i = from; i < total; i++) {
      if (h.l[i] < min) min = h.l[i];
      if (h.h[i] > max) max = h.h[i];
      if (h.v[i] > maxV) maxV = h.v[i];
    }
    const pad = (max - min) * 0.1;
    min -= pad;
    max += pad;
    const range = max - min;
    this.maxV = maxV;
    this.mid = (max + min) / 2;
    this.yScale = 26 / range;

    const yOf = (p: number) => (p - this.mid) * this.yScale;

    const x0 = -((count - 1) * this.spacing) / 2;

    for (let i = 0; i < count; i++) {
      const idx = from + i;
      this.rows.push({
        x: x0 + i * this.spacing,
        o: h.o[idx],
        h: h.h[idx],
        l: h.l[idx],
        c: h.c[idx],
        v: h.v[idx],
        yO: yOf(h.o[idx]),
        yC: yOf(h.c[idx]),
        yH: yOf(h.h[idx]),
        yL: yOf(h.l[idx]),
      });
    }

    const upColor = new THREE.Color('#FF304F');
    const downColor = new THREE.Color('#00E68A');

    /* ------------------------------ bodies -------------------------------- */
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    this.bodyMat = new THREE.MeshStandardMaterial({
      roughness: 0.42,
      metalness: 0.18,
      transparent: true,
      opacity: 1,
    });
    this.body = new THREE.InstancedMesh(bodyGeo, this.bodyMat, count);
    this.body.frustumCulled = false;
    this.group.add(this.body);

    this.wickMat = new THREE.MeshStandardMaterial({
      color: 0x9fc7d6,
      roughness: 0.5,
      metalness: 0.1,
      transparent: true,
      opacity: 0.65,
    });
    this.wick = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.wickMat, count);
    this.wick.frustumCulled = false;
    this.group.add(this.wick);

    this.rows.forEach((r, i) => {
      const up = r.c >= r.o;
      this.body.setColorAt(i, up ? upColor : downColor);
      this.wick.setColorAt(i, up ? upColor : downColor);
    });
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    if (this.wick.instanceColor) this.wick.instanceColor.needsUpdate = true;

    /* ------------------------------ volume -------------------------------- */
    this.volMat = new THREE.MeshStandardMaterial({
      roughness: 0.6,
      metalness: 0.05,
      transparent: true,
      opacity: 0.55,
    });
    this.volBars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.volMat, count);
    this.volBars.frustumCulled = false;
    this.group.add(this.volBars);
    const dimUp = new THREE.Color('#8B1A2A');
    const dimDown = new THREE.Color('#0A6B45');
    this.rows.forEach((r, i) => {
      this.volBars.setColorAt(i, r.c >= r.o ? dimUp : dimDown);
    });
    if (this.volBars.instanceColor) this.volBars.instanceColor.needsUpdate = true;

    /* ------------------------------- MA ---------------------------------- */
    const closesArr = Array.from(h.c);
    const ma5 = sma(closesArr, 5);
    const ma20 = sma(closesArr, 20);
    const ma60 = sma(closesArr, 60);
    const mkLine = (vals: number[], color: number, opacity: number, z: number) => {
      const pts: number[] = [];
      for (let i = 0; i < count; i++) {
        const idx = from + i;
        const v = vals[idx];
        if (!isFinite(v)) continue;
        pts.push(this.rows[i].x, yOf(v), z);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const line = new THREE.Line(
        g,
        new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      line.frustumCulled = false;
      this.group.add(line);
      this.maLines.push(line);
      return line;
    };
    mkLine(ma5, 0xffd166, 0.9, 0.7);
    mkLine(ma20, 0x00e5ff, 0.85, 0.72);
    mkLine(ma60, 0xa855f7, 0.8, 0.74);

    /* ---------------------------- bollinger ------------------------------- */
    const bb = boll(closesArr, 20, 2);
    const verts: number[] = [];
    const idxs: number[] = [];
    let vcount = 0;
    for (let i = 0; i < count; i++) {
      const idx = from + i;
      if (!isFinite(bb.upper[idx])) continue;
      verts.push(this.rows[i].x, yOf(bb.upper[idx]), -0.2);
      verts.push(this.rows[i].x, yOf(bb.lower[idx]), -0.2);
      if (vcount > 0) {
        const b = vcount * 2;
        idxs.push(b - 2, b - 1, b, b, b - 1, b + 1);
      }
      vcount++;
    }
    if (vcount > 1) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(idxs);
      const m = new THREE.MeshBasicMaterial({
        color: 0x0a6d8a,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.bollMesh = new THREE.Mesh(g, m);
      this.bollMesh.frustumCulled = false;
      this.group.add(this.bollMesh);
    }

    /* ------------------------ volume profile ridge ------------------------ */
    const profile = volumeProfile(
      Array.from(h.h).slice(from),
      Array.from(h.l).slice(from),
      Array.from(h.c).slice(from),
      Array.from(h.v).slice(from),
      40,
    );
    if (profile.length) {
      const pm = new THREE.MeshBasicMaterial({
        color: 0x00ffb2,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const prof = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), pm, profile.length);
      const maxW = Math.max(...profile.map((p) => p.weight));
      const binH = (range / profile.length) * this.yScale;
      profile.forEach((p, i) => {
        const w = 0.6 + (p.weight / maxW) * 10;
        const mtx = new THREE.Matrix4();
        mtx.compose(
          new THREE.Vector3(31 + w / 2, yOf(p.price), -4),
          new THREE.Quaternion(),
          new THREE.Vector3(w, binH * 0.78, 1.1),
        );
        prof.setMatrixAt(i, mtx);
      });
      prof.instanceMatrix.needsUpdate = true;
      prof.frustumCulled = false;
      this.profile = prof;
      this.group.add(prof);
    }

    /* -------------------------------- grid -------------------------------- */
    const floorY = -17.5;
    const gp: number[] = [];
    for (let i = -6; i <= 6; i++) {
      gp.push(-30, floorY, i * 3, 30, floorY, i * 3);
    }
    for (let i = -6; i <= 6; i++) {
      gp.push(i * 5, floorY, -20, i * 5, floorY, 20);
    }
    for (let i = -5; i <= 5; i++) {
      gp.push(-28, i * 3.2, -16, 28, i * 3.2, -16);
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    const grid = new THREE.LineSegments(
      gg,
      new THREE.LineBasicMaterial({
        color: 0x1a4c5c,
        transparent: true,
        opacity: 0.4,
      }),
    );
    grid.position.z = 0;
    this.gridGroup.add(grid);
    this.group.add(this.gridGroup);

    // close price line
    const last = this.rows[this.rows.length - 1];
    const lp: number[] = [];
    for (let i = 0; i <= 40; i++) lp.push(-27 + (i / 40) * 60, last.yC, 0.9);
    const lpg = new THREE.BufferGeometry();
    lpg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    this.priceLine = new THREE.Line(
      lpg,
      new THREE.LineDashedMaterial({
        color: 0xffd166,
        dashSize: 0.7,
        gapSize: 0.45,
        transparent: true,
        opacity: 0.7,
      }),
    );
    this.priceLine.computeLineDistances();
    this.group.add(this.priceLine);

    // soft backdrop plane behind the data
    this.backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 70),
      new THREE.MeshBasicMaterial({
        color: 0x03131c,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    this.backdrop.position.z = -24;
    this.group.add(this.backdrop);

    /* -------------------------------- info -------------------------------- */
    const lastIdx = total - 1;
    const m = macd(Array.from(h.c));
    const r = rsi(Array.from(h.c), 14);
    let sumV = 0;
    for (let i = total - 20; i < total; i++) sumV += h.v[i];
    const avgV = sumV / 20;

    this.info = {
      code: stock.code,
      name: stock.name,
      min,
      max,
      last: stock.price,
      pct: stock.pct,
      ma5: ma5[lastIdx],
      ma20: ma20[lastIdx],
      ma60: ma60[lastIdx],
      rsi: r[lastIdx],
      macd: m.hist[lastIdx],
      dif: m.dif[lastIdx],
      dea: m.dea[lastIdx],
      volumeRatio: h.v[lastIdx] / avgV,
      profileEstimate: true,
    };

    this.setDepth(this.depth, true);
    this.setXray(this.xray, true);
  }

  setDepth(p: number, immediate = false) {
    this.depth = p;
    const bodyDepth = 0.06 + p * 1.5;
    const wickDepth = 0.05 + p * 0.9;
    const volZ = -0.4 - p * 9.5;
    const volY = -13.6 - p * 1.2;
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const v = new THREE.Vector3();

    this.rows.forEach((row, i) => {
      const up = row.c >= row.o;
      const bodyH = Math.max(0.12, Math.abs(row.yC - row.yO));
      const bodyY = (row.yC + row.yO) / 2;
      s.set(this.spacing * 0.66, bodyH, bodyDepth);
      v.set(row.x, bodyY, 0);
      mtx.compose(v, q, s);
      this.body.setMatrixAt(i, mtx);

      const wickH = Math.max(0.05, row.yH - row.yL);
      s.set(0.07, wickH, wickDepth);
      v.set(row.x, (row.yH + row.yL) / 2, 0);
      mtx.compose(v, q, s);
      this.wick.setMatrixAt(i, mtx);

      const vh = Math.max(0.15, (row.v / this.maxV) * 7);
      s.set(this.spacing * 0.5, vh, 0.55 + p * 1.2);
      v.set(row.x, volY + vh / 2, volZ);
      mtx.compose(v, q, s);
      this.volBars.setMatrixAt(i, mtx);
      void up;
    });
    this.body.instanceMatrix.needsUpdate = true;
    this.wick.instanceMatrix.needsUpdate = true;
    this.volBars.instanceMatrix.needsUpdate = true;

    this.gridGroup.position.z = -p * 8;
    if (!immediate) {
      this.maLines.forEach((l) => gsap.to(l.position, { z: p * 0.5, duration: 0.9, ease: 'power2.out' }));
    } else {
      this.maLines.forEach((l) => (l.position.z = p * 0.5));
    }
  }

  setXray(p: number, immediate = false) {
    this.xray = p;
    const dur = immediate ? 0 : 0.9;
    gsap.to(this.bodyMat, { opacity: 1 - p * 0.72, duration: dur });
    gsap.to(this.wickMat, { opacity: 0.65 - p * 0.4, duration: dur });
    gsap.to(this.volMat, { opacity: 0.55 + p * 0.4, duration: dur });
    if (this.bollMesh) {
      gsap.to((this.bollMesh.material as THREE.MeshBasicMaterial), {
        opacity: 0.16 + p * 0.38,
        duration: dur,
      });
    }
    if (this.profile) {
      gsap.to(this.profile.material as THREE.MeshBasicMaterial, { opacity: p * 0.55, duration: dur });
    }
    this.maLines.forEach((l, i) => {
      const mat = l.material as THREE.LineBasicMaterial;
      gsap.to(mat, { opacity: (i === 0 ? 0.9 : i === 1 ? 0.85 : 0.8) + p * 0.1, duration: dur });
    });
    gsap.to(this.bodyMat, { metalness: 0.18 + p * 0.5, duration: dur });
  }

  setOpacity(v: number) {
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && 'opacity' in m) {
        const base = (m as THREE.Material & { userData: { baseOpacity?: number } }).userData.baseOpacity;
        if (base === undefined) {
          (m as THREE.Material & { userData: { baseOpacity?: number } }).userData.baseOpacity =
            (m as THREE.Material & { opacity: number }).opacity;
        }
        const b = (m as THREE.Material & { userData: { baseOpacity?: number } }).userData.baseOpacity ?? 1;
        gsap.to(m, { opacity: b * v, duration: 0.4 });
      }
    });
    this.group.visible = v > 0.01;
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.group.rotation.y += (0.0 - this.group.rotation.y) * Math.min(1, dt * 2);
  }
}
