import * as THREE from 'three';
import gsap from 'gsap';
import type { Stock } from '../data/market';

const COLS = 56;
const ROWS = 50;
const SX = 0.66;
const SY = 0.56;

/**
 * Quant scanner: a dense matrix of 2800 micro quotes, swept by a light beam,
 * collapsing to the handful of names that pass every filter stage.
 */
export class ScannerScene {
  group = new THREE.Group();
  private mesh!: THREE.InstancedMesh;
  private mat!: THREE.MeshBasicMaterial;
  private stocks: Stock[] = [];
  private baseX: Float32Array = new Float32Array(COLS * ROWS);
  private baseY: Float32Array = new Float32Array(COLS * ROWS);
  private curScale: Float32Array = new Float32Array(COLS * ROWS).fill(1);
  private curZ: Float32Array = new Float32Array(COLS * ROWS);
  private curBright: Float32Array = new Float32Array(COLS * ROWS).fill(0.55);
  private tScale: Float32Array = new Float32Array(COLS * ROWS).fill(1);
  private tZ: Float32Array = new Float32Array(COLS * ROWS);
  private tBright: Float32Array = new Float32Array(COLS * ROWS).fill(0.55);
  private tPosX: Float32Array = new Float32Array(COLS * ROWS);
  private tPosY: Float32Array = new Float32Array(COLS * ROWS);
  private curPosX: Float32Array = new Float32Array(COLS * ROWS);
  private curPosY: Float32Array = new Float32Array(COLS * ROWS);
  private selected = new Set<number>();
  private baseColors: THREE.Color[] = [];
  private scanX = -20;
  private beam!: THREE.Mesh;
  private beamUniforms: Record<string, THREE.IUniform>;
  private frame!: THREE.LineSegments;
  private dirtyMat = true;
  private tmpM = new THREE.Matrix4();
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private labelText = '';

  constructor(stocks: Stock[]) {
    this.stocks = stocks;
    this.group.visible = false;

    const geo = new THREE.PlaneGeometry(0.4, 0.5);
    this.mat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.92,
      vertexColors: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const n = COLS * ROWS;
    this.mesh = new THREE.InstancedMesh(geo, this.mat, n);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    const totalX = (COLS - 1) * SX;
    const totalY = (ROWS - 1) * SY;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        const x = -totalX / 2 + c * SX;
        const y = totalY / 2 - r * SY;
        this.baseX[i] = x;
        this.baseY[i] = y;
        this.curPosX[i] = x;
        this.curPosY[i] = y;
        this.tPosX[i] = x;
        this.tPosY[i] = y;
        const s = stocks[i % stocks.length];
        const col = new THREE.Color(s ? s.color : '#22303c').multiplyScalar(0.55);
        this.baseColors.push(col);
        this.mesh.setColorAt(i, col);
      }
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (let i = 0; i < n; i++) {
      this.tmpM.compose(
        this.tmpV.set(this.baseX[i], this.baseY[i], 0),
        this.tmpQ,
        this.tmpS.set(1, 1, 1),
      );
      this.mesh.setMatrixAt(i, this.tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    /* ------------------------------- beam -------------------------------- */
    this.beamUniforms = { uOpacity: { value: 0 }, uColor: { value: new THREE.Color('#7FF3FF') } };
    this.beam = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, totalY + 6),
      new THREE.ShaderMaterial({
        uniforms: this.beamUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uOpacity; uniform vec3 uColor;
          varying vec2 vUv;
          void main(){
            float x = abs(vUv.x - 0.5) * 2.0;
            float core = pow(1.0 - x, 3.0);
            float fadeY = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
            float a = core * fadeY * uOpacity;
            gl_FragColor = vec4(uColor * (1.2 + core * 2.0), a);
          }`,
      }),
    );
    this.beam.position.z = 1.6;
    this.group.add(this.beam);

    /* ------------------------------ frame -------------------------------- */
    const fx = totalX / 2 + 1.6;
    const fy = totalY / 2 + 1.4;
    const fp: number[] = [
      -fx, fy, 0, fx, fy, 0,
      fx, fy, 0, fx, -fy, 0,
      fx, -fy, 0, -fx, -fy, 0,
      -fx, -fy, 0, -fx, fy, 0,
    ];
    const tick = 1.4;
    const corners = [
      [-fx, fy],
      [fx, fy],
      [fx, -fy],
      [-fx, -fy],
    ];
    corners.forEach(([cx, cy]) => {
      const sx = cx > 0 ? -1 : 1;
      const sy = cy > 0 ? -1 : 1;
      fp.push(cx, cy, 0, cx + sx * tick, cy, 0);
      fp.push(cx, cy, 0, cx, cy + sy * tick, 0);
    });
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    this.frame = new THREE.LineSegments(
      fg,
      new THREE.LineBasicMaterial({
        color: 0x0e4f63,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.frame.position.z = 0.2;
    this.group.add(this.frame);
  }

  reset() {
    const n = COLS * ROWS;
    this.selected.clear();
    for (let i = 0; i < n; i++) {
      this.tScale[i] = 1;
      this.tZ[i] = 0;
      this.tBright[i] = 0.55;
      this.tPosX[i] = this.baseX[i];
      this.tPosY[i] = this.baseY[i];
      this.curScale[i] = 1;
      this.curZ[i] = 0;
      this.curBright[i] = 0.55;
      this.curPosX[i] = this.baseX[i];
      this.curPosY[i] = this.baseY[i];
      this.mesh.setColorAt(i, this.baseColors[i]);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.beamUniforms.uOpacity.value = 0;
    this.dirtyMat = true;
  }

  /** sweep the beam, then lock the matching instances */
  play(onBeamDone?: () => void) {
    this.reset();
    this.scanX = -22;
    this.beam.position.x = this.scanX;
    const state = { v: 0 };
    const tl = gsap.timeline();
    tl.to(this.beamUniforms.uOpacity, { value: 1, duration: 0.25 }, 0);
    tl.to(state, {
      v: 1,
      duration: 2.1,
      ease: 'power1.inOut',
      onUpdate: () => {
        this.scanX = -22 + state.v * 44;
        this.beam.position.x = this.scanX;
      },
    }, 0.1);
    tl.to(this.beamUniforms.uOpacity, { value: 0, duration: 0.5 }, 2.15);
    tl.add(() => onBeamDone && onBeamDone());
  }

  applySelection(indices: number[]) {
    const n = COLS * ROWS;
    this.selected = new Set(indices);
    const picked = indices.length;
    indices.forEach((idx, k) => {
      if (idx < 0 || idx >= n) return;
      const col = k % 4;
      const row = Math.floor(k / 4);
      this.tPosX[idx] = -7.2 + col * 4.8;
      this.tPosY[idx] = 4.2 - row * 5.4;
      this.tScale[idx] = 3.1;
      this.tZ[idx] = 5;
      this.tBright[idx] = 1.8;
    });
    for (let i = 0; i < n; i++) {
      if (!this.selected.has(i)) {
        this.tScale[i] = 0.28;
        this.tZ[i] = -7;
        this.tBright[i] = 0.12;
      }
    }
    this.labelText = String(picked);
    this.dirtyMat = true;
  }

  setOpacity(v: number) {
    this.mat.opacity = 0.92 * v;
    this.group.visible = v > 0.01;
  }

  update(dt: number, t: number) {
    if (!this.group.visible) return;
    const n = COLS * ROWS;
    const k = Math.min(1, dt * 7);
    const m = this.tmpM;
    let changed = this.dirtyMat;

    for (let i = 0; i < n; i++) {
      this.curScale[i] += (this.tScale[i] - this.curScale[i]) * k;
      this.curZ[i] += (this.tZ[i] - this.curZ[i]) * k;
      this.curBright[i] += (this.tBright[i] - this.curBright[i]) * k;
      this.curPosX[i] += (this.tPosX[i] - this.curPosX[i]) * k;
      this.curPosY[i] += (this.tPosY[i] - this.curPosY[i]) * k;

      const wave = Math.sin(t * 0.9 + this.baseX[i] * 0.32 + this.baseY[i] * 0.22) * 0.18;
      const scanBoost =
        Math.abs(this.baseX[i] - this.scanX) < 1.3
          ? 1 - Math.abs(this.baseX[i] - this.scanX) / 1.3
          : 0;

      const scale = this.curScale[i];
      this.tmpV.set(this.curPosX[i], this.curPosY[i], this.curZ[i] + wave);
      this.tmpS.set(scale, scale, 1);
      m.compose(this.tmpV, this.tmpQ, this.tmpS);
      this.mesh.setMatrixAt(i, m);

      if (changed || scanBoost > 0.01) {
        this.tmpC
          .copy(this.baseColors[i])
          .multiplyScalar(this.curBright[i] + scanBoost * 1.6);
        this.mesh.setColorAt(i, this.tmpC);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor && (changed || this.scanX > -30)) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    if (changed) {
      this.dirtyMat = false;
      gsap.delayedCall(0.8, () => {
        this.tmpC.set('#000000');
        void this.tmpC;
        this.dirtyMat = true;
      });
    }
    void this.tmpS;
    void this.labelText;
  }
}
