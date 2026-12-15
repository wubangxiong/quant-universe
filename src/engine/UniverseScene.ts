import * as THREE from 'three';
import gsap from 'gsap';
import type { MarketData, Stock, SectorStat } from '../data/market';
import { ScreenLabels, type LabelHandle } from './labels';

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute vec3 aBlast;
  attribute float aSize;
  attribute float aPulse;
  attribute float aSeed;

  uniform float uTime;
  uniform float uBlast;
  uniform float uGather;
  uniform float uPixel;
  uniform float uSizeScale;
  uniform float uOpacity;
  uniform vec3  uFocus;
  uniform float uFocusOn;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float stagger = aSeed * 0.4;
    float g = clamp((uGather - stagger) / (1.0 - stagger), 0.0, 1.0);
    g = g * g * (3.0 - 2.0 * g);

    vec3 blastPos = aBlast * uBlast;
    vec3 p = mix(blastPos, position, g);

    float drift = g * 0.55;
    p.x += sin(uTime * 0.23 + aSeed * 9.0) * drift * 0.34;
    p.y += cos(uTime * 0.19 + aSeed * 7.0) * drift * 0.24;
    p.z += sin(uTime * 0.17 + aSeed * 5.0) * drift * 0.3;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = max(1.0, -mv.z);

    float pulse = 1.0 + sin(uTime * 2.2 + aSeed * 6.2831) * 0.18 * aPulse;

    float focusBoost = 1.0;
    if (uFocusOn > 0.5) {
      float d = distance(position, uFocus);
      focusBoost += (1.0 - smoothstep(0.0, 7.0, d)) * 2.4;
    }

    float grow = mix(0.28, 1.0, g);
    gl_PointSize = aSize * uSizeScale * pulse * focusBoost * grow * uPixel * (300.0 / dist);
    gl_PointSize = clamp(gl_PointSize, 0.7, 120.0);

    gl_Position = projectionMatrix * mv;

    float depthFade = smoothstep(190.0, 35.0, dist);
    vAlpha = uOpacity * (0.28 + 0.72 * depthFade);
    vColor = aColor;
  }
`;

const FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.06, d);
    float glow = pow(core, 2.1);
    vec3 col = vColor * (0.5 + 1.9 * glow);
    gl_FragColor = vec4(col * glow, glow * vAlpha);
  }
`;

const BEAM_VERT = /* glsl */ `
  attribute float aT;
  attribute vec3 aColor;
  varying float vT;
  varying vec3 vColor;
  void main() {
    vT = aT;
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying float vT;
  varying vec3 vColor;
  void main() {
    float head = fract(vT - uTime * 0.13);
    float pulse = pow(1.0 - head, 14.0);
    float a = (0.045 + pulse * 0.85) * uOpacity;
    vec3 c = vColor * (0.45 + pulse * 2.2);
    gl_FragColor = vec4(c, a);
  }
`;

export class UniverseScene {
  group = new THREE.Group();
  points!: THREE.Points;
  uniforms: Record<string, THREE.IUniform>;
  private beamUniforms: Record<string, THREE.IUniform>;
  beams!: THREE.LineSegments;
  private dust!: THREE.Points;
  private dustUniforms: Record<string, THREE.IUniform>;
  private radar!: THREE.Group;
  private radarDisc!: THREE.Mesh;
  private radarUniforms: Record<string, THREE.IUniform>;
  private reticle!: THREE.Group;
  private reticleMat!: THREE.LineBasicMaterial;
  private labels: ScreenLabels;
  private labelHandles: LabelHandle[] = [];
  private labelAnchors: THREE.Vector3[] = [];
  private stocks: Stock[];
  private sectorAnchors: SectorStat[] = [];
  private tmp = new THREE.Vector3();
  private introTl?: gsap.core.Timeline;
  selected: Stock | null = null;
  onSectorClick: (key: string) => void;

  constructor(market: MarketData, labelLayer: HTMLElement, onSectorClick: (key: string) => void) {
    this.stocks = market.stocks;
    this.sectorAnchors = market.sectors;
    this.onSectorClick = onSectorClick;
    this.labels = new ScreenLabels(labelLayer);

    const count = market.stocks.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const blasts = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const pulses = new Float32Array(count);
    const seeds = new Float32Array(count);
    const color = new THREE.Color();

    market.stocks.forEach((s, i) => {
      positions[i * 3] = s.pos[0];
      positions[i * 3 + 1] = s.pos[1];
      positions[i * 3 + 2] = s.pos[2];

      color.set(s.color);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;

      const dir = new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]).normalize();
      const r = 16 + Math.pow(Math.random(), 1.5) * 62;
      blasts[i * 3] = dir.x * r;
      blasts[i * 3 + 1] = dir.y * r * 0.7;
      blasts[i * 3 + 2] = dir.z * r;

      sizes[i] = s.size;
      pulses[i] = Math.min(1, s.activity * 0.55);
      seeds[i] = (i % 997) / 997;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aBlast', new THREE.BufferAttribute(blasts, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPulse', new THREE.BufferAttribute(pulses, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uBlast: { value: 0 },
      uGather: { value: 0 },
      uPixel: { value: 1 },
      uSizeScale: { value: 1.55 },
      uOpacity: { value: 1 },
      uFocus: { value: new THREE.Vector3() },
      uFocusOn: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    /* ------------------------------- beams ------------------------------- */
    const corr = market.correlations;
    const pairs: { a: number; b: number; w: number }[] = [];
    for (let i = 0; i < corr.length; i++) {
      for (let j = i + 1; j < corr.length; j++) {
        if (corr[i][j] >= 0.62) pairs.push({ a: i, b: j, w: corr[i][j] });
      }
    }
    pairs.sort((p, q) => q.w - p.w);
    const chosen = pairs.slice(0, 26);

    const segs = 36;
    const beamPositions: number[] = [];
    const beamT: number[] = [];
    const beamColors: number[] = [];
    const cA = new THREE.Color();
    chosen.forEach((pair, pi) => {
      const A = market.sectors[pair.a].anchor;
      const B = market.sectors[pair.b].anchor;
      const mid = new THREE.Vector3((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2);
      const lift = 6 + mid.length() * 0.18;
      mid.y += lift;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(...A),
        mid,
        new THREE.Vector3(...B),
      );
      const pts = curve.getPoints(segs);
      cA.set(market.sectors[pair.a].tone);
      for (let s = 0; s < segs; s++) {
        const p0 = pts[s];
        const p1 = pts[s + 1];
        beamPositions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        // each beam gets its own phase offset so the flow is not synchronised
        const phase = pi * 0.137;
        beamT.push((t0 + phase) % 1, (t1 + phase) % 1);
        const k = 0.35 + pair.w * 0.55;
        beamColors.push(cA.r * k, cA.g * k, cA.b * k, cA.r * k, cA.g * k, cA.b * k);
      }
    });

    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(beamPositions, 3));
    beamGeo.setAttribute('aT', new THREE.Float32BufferAttribute(beamT, 1));
    beamGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(beamColors, 3));

    this.beamUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    };
    this.beams = new THREE.LineSegments(
      beamGeo,
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        uniforms: this.beamUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.beams.frustumCulled = false;
    this.group.add(this.beams);

    /* ------------------------------- dust -------------------------------- */
    const dustCount = 1600;
    const dp = new Float32Array(dustCount * 3);
    const ds = new Float32Array(dustCount);
    const dc = new Float32Array(dustCount * 3);
    const dseed = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      const r = 60 + Math.random() * 110;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      dp[i * 3] = Math.sin(ph) * Math.cos(th) * r;
      dp[i * 3 + 1] = Math.cos(ph) * r * 0.6;
      dp[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
      ds[i] = 0.5 + Math.random() * 1.4;
      const t = 0.1 + Math.random() * 0.25;
      dc[i * 3] = 0.15 * t;
      dc[i * 3 + 1] = 0.55 * t;
      dc[i * 3 + 2] = 0.8 * t;
      dseed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(ds, 1));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dseed, 1));
    this.dustUniforms = { uTime: { value: 0 }, uPixel: { value: 1 }, uOpacity: { value: 0.9 } };
    this.dust = new THREE.Points(
      dustGeo,
      new THREE.ShaderMaterial({
        uniforms: this.dustUniforms,
        vertexShader: /* glsl */ `
          attribute float aSize; attribute float aSeed; attribute vec3 color;
          uniform float uTime; uniform float uPixel; uniform float uOpacity;
          varying vec3 vColor; varying float vA;
          void main(){
            vec3 p = position;
            p.y += sin(uTime*0.12 + aSeed*8.0)*2.0;
            vec4 mv = modelViewMatrix * vec4(p,1.0);
            gl_PointSize = aSize * uPixel * (90.0 / max(1.0,-mv.z));
            gl_Position = projectionMatrix * mv;
            float tw = 0.55 + 0.45*sin(uTime*1.1 + aSeed*20.0);
            vColor = color; vA = uOpacity * tw;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor; varying float vA;
          void main(){
            vec2 uv = gl_PointCoord - 0.5;
            float d = length(uv);
            if (d > 0.5) discard;
            float a = smoothstep(0.5, 0.0, d);
            gl_FragColor = vec4(vColor, a * a * vA);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.dust.frustumCulled = false;
    this.group.add(this.dust);

    /* ------------------------------ radar -------------------------------- */
    this.radar = new THREE.Group();
    this.radar.position.set(0, 0, -46);
    const ringGeo = new THREE.RingGeometry(1, 1.004, 128);
    const mkRing = (r: number, op: number) => {
      const m = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0x0d5a72,
          transparent: true,
          opacity: op,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      m.scale.setScalar(r);
      return m;
    };
    for (let i = 1; i <= 5; i++) this.radar.add(mkRing(i * 9.2, 0.16 + (5 - i) * 0.02));

    const tickGeo = new THREE.BufferGeometry();
    const tickPts: number[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r0 = i % 6 === 0 ? 40 : 44.5;
      const r1 = 46;
      tickPts.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
    }
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
    const ticks = new THREE.LineSegments(
      tickGeo,
      new THREE.LineBasicMaterial({
        color: 0x0d5a72,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.radar.add(ticks);

    this.radarUniforms = { uTime: { value: 0 }, uOpacity: { value: 0.75 } };
    this.radarDisc = new THREE.Mesh(
      new THREE.CircleGeometry(46, 96),
      new THREE.ShaderMaterial({
        uniforms: this.radarUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uOpacity;
          varying vec2 vUv;
          void main(){
            vec2 p = vUv * 2.0 - 1.0;
            float a = atan(p.y, p.x);
            float t = fract((a / 6.2831853) + 0.5 - uTime * 0.055);
            float sweep = pow(1.0 - t, 7.0);
            float r = length(p);
            float falloff = smoothstep(1.0, 0.15, r);
            float rings = smoothstep(0.985, 1.0, fract(r * 5.0));
            vec3 col = vec3(0.0, 0.62, 0.82);
            gl_FragColor = vec4(col * (sweep * 1.5 + rings * 0.15), (sweep * 0.42 + rings * 0.05) * falloff * uOpacity);
          }`,
      }),
    );
    this.radar.add(this.radarDisc);
    this.group.add(this.radar);

    /* ----------------------------- reticle ------------------------------- */
    this.reticle = new THREE.Group();
    const reticlePts: number[] = [];
    const R = 1.6;
    const gap = 0.55;
    for (let corner = 0; corner < 4; corner++) {
      const sx = corner % 2 === 0 ? 1 : -1;
      const sy = corner < 2 ? 1 : -1;
      reticlePts.push(sx * R, sy * (R - gap), 0, sx * R, sy * R, 0);
      reticlePts.push(sx * (R - gap), sy * R, 0, sx * R, sy * R, 0);
    }
    const reticleGeo = new THREE.BufferGeometry();
    reticleGeo.setAttribute('position', new THREE.Float32BufferAttribute(reticlePts, 3));
    this.reticleMat = new THREE.LineBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.reticle.add(new THREE.LineSegments(reticleGeo, this.reticleMat));
    const lockRing = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.42, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    lockRing.name = 'lockRing';
    this.reticle.add(lockRing);
    this.reticle.visible = false;
    this.group.add(this.reticle);

    /* ----------------------------- labels -------------------------------- */
    this.sectorAnchors.forEach((sec) => {
      const anchor = new THREE.Vector3(sec.anchor[0], sec.anchor[1] + 7.6, sec.anchor[2]);
      const pct = (sec.avgPct > 0 ? '+' : '') + sec.avgPct.toFixed(2) + '%';
      const cls = sec.avgPct >= 0 ? 'up' : 'down';
      const h = this.labels.add(
        `<div class="sl-name">${sec.name}<span class="sl-count">${sec.count}</span></div>
         <div class="sl-en">${sec.en}</div>
         <div class="sl-pct ${cls}">${pct}</div>`,
        'sector-label',
        () => this.onSectorClick(sec.key),
      );
      this.labels.anchor(h, anchor);
      this.labelHandles.push(h);
      this.labelAnchors.push(anchor);
    });
  }

  setPixelRatio(r: number) {
    this.uniforms.uPixel.value = r;
    this.dustUniforms.uPixel.value = r;
  }

  playIntro() {
    this.introTl?.kill();
    this.uniforms.uBlast.value = 0;
    this.uniforms.uGather.value = 0;
    this.beamUniforms.uOpacity.value = 0;
    this.radarUniforms.uOpacity.value = 0.0;
    this.labelHandles.forEach((h) => h.setVisible(false));

    const tl = gsap.timeline();
    tl.to(this.uniforms.uBlast, { value: 1, duration: 1.05, ease: 'power2.out' }, 0.1);
    tl.to(this.uniforms.uGather, { value: 1, duration: 3.0, ease: 'power2.inOut' }, 0.85);
    tl.to(this.beamUniforms.uOpacity, { value: 1, duration: 1.2, ease: 'power2.out' }, 2.4);
    tl.to(this.radarUniforms.uOpacity, { value: 0.75, duration: 1.6 }, 2.0);
    tl.add(() => {
      this.labelHandles.forEach((h) => h.setVisible(true));
      this.labelHandles.forEach((h, i) =>
        gsap.fromTo(
          h.el,
          { opacity: 0, scale: 0.9 },
          { opacity: 1, scale: 1, duration: 0.6, delay: i * 0.045, ease: 'power2.out' },
        ),
      );
    }, 3.1);
    this.introTl = tl;
  }

  /** instantly collapse to the fully formed state (used when re-entering) */
  snapFormed() {
    this.introTl?.kill();
    this.uniforms.uBlast.value = 1;
    this.uniforms.uGather.value = 1;
    this.beamUniforms.uOpacity.value = 1;
    this.radarUniforms.uOpacity.value = 0.75;
    this.labelHandles.forEach((h) => h.setVisible(true));
  }

  setOpacity(v: number) {
    gsap.to(this.uniforms.uOpacity, { value: v, duration: 0.45 });
    gsap.to(this.beamUniforms.uOpacity, { value: v, duration: 0.45 });
    gsap.to(this.radarUniforms.uOpacity, { value: 0.75 * v, duration: 0.45 });
    this.labelHandles.forEach((h) => {
      h.el.style.opacity = String(v);
      h.setVisible(v > 0.9);
    });
  }

  focus(stock: Stock) {
    this.selected = stock;
    this.uniforms.uFocus.value.set(stock.pos[0], stock.pos[1], stock.pos[2]);
    this.uniforms.uFocusOn.value = 1;
    const ring = this.reticle.getObjectByName('lockRing') as THREE.Mesh;
    this.reticle.position.set(stock.pos[0], stock.pos[1], stock.pos[2]);
    this.reticle.visible = true;
    this.reticle.scale.setScalar(stock.size * 1.5 + 0.6);
    gsap.to(this.reticleMat, { opacity: 0.95, duration: 0.4 });
    gsap.fromTo(
      ring.scale,
      { x: 2.4, y: 2.4 },
      { x: 1, y: 1, duration: 0.8, ease: 'power3.out' },
    );
  }

  clearFocus() {
    this.selected = null;
    this.uniforms.uFocusOn.value = 0;
    this.reticle.visible = false;
  }

  update(dt: number, t: number, camera: THREE.Camera, w: number, h: number, labelFade: number) {
    this.uniforms.uTime.value = t;
    this.beamUniforms.uTime.value = t;
    this.dustUniforms.uTime.value = t;
    this.radarUniforms.uTime.value = t;
    this.group.rotation.y += dt * 0.012;
    this.radar.rotation.z -= dt * 0.03;

    if (this.reticle.visible) {
      this.reticle.quaternion.copy(camera.quaternion);
      const s = 1 + Math.sin(t * 4) * 0.06;
      this.reticle.scale.setScalar((this.selected?.size || 1) * 1.5 * s + 0.6);
    }

    // reseat the labels on their rotating anchors
    this.labelAnchors.forEach((anchor, i) => {
      this.tmp.copy(anchor).applyMatrix4(this.group.matrixWorld);
      this.labels.anchor(this.labelHandles[i], this.tmp);
    });
    this.labels.project(camera, w, h, labelFade);
  }
}
