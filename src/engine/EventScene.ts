import * as THREE from 'three';
import gsap from 'gsap';
import type { MarketEvent, EventNode } from '../data/events';
import { ScreenLabels, type LabelHandle } from './labels';

const EDGE_VERT = /* glsl */ `
  attribute float aT;
  attribute vec3 aColor;
  attribute float aPhase;
  varying float vT;
  varying vec3 vColor;
  varying float vPhase;
  void main() {
    vT = aT;
    vColor = aColor;
    vPhase = aPhase;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EDGE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying float vT;
  varying vec3 vColor;
  varying float vPhase;
  void main() {
    float head = fract(vT * 1.0 - uTime * 0.22 + vPhase);
    float pulse = pow(head, 26.0);
    float line = 0.16;
    float a = (line + pulse * 1.25) * uOpacity;
    vec3 c = vColor * (0.55 + pulse * 2.6);
    gl_FragColor = vec4(c, a);
  }
`;

interface NodeView {
  node: EventNode;
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
  glow: THREE.Sprite;
  label: LabelHandle;
}

export class EventScene {
  group = new THREE.Group();
  private labels: ScreenLabels;
  private labelLayer: HTMLElement;
  private event?: MarketEvent;
  private nodeViews: NodeView[] = [];
  private edgeMesh?: THREE.LineSegments;
  private edgeUniforms: Record<string, THREE.IUniform>;
  private shockRings: THREE.Mesh[] = [];
  private coreHalo?: THREE.Sprite;
  private pulse = 0;
  private focusId: string | null = null;
  private glowTex: THREE.Texture;
  private tmp = new THREE.Vector3();
  private introTl?: gsap.core.Timeline;

  constructor(labelLayer: HTMLElement) {
    this.labels = new ScreenLabels(labelLayer);
    this.labelLayer = labelLayer;
    this.group.visible = false;
    this.edgeUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
    };
    this.glowTex = makeGlowTexture();
  }

  private clear() {
    this.introTl?.kill();
    this.labels.clear();
    this.nodeViews = [];
    this.shockRings = [];
    const kill: THREE.Object3D[] = [];
    this.group.traverse((o) => {
      if (o !== this.group) kill.push(o);
    });
    kill.forEach((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
      this.group.remove(o);
    });
    this.edgeMesh = undefined;
    this.coreHalo = undefined;
  }

  build(evt: MarketEvent) {
    this.clear();
    this.event = evt;
    this.group.visible = true;
    this.focusId = null;

    const nodeMap = new Map<string, EventNode>();
    evt.nodes.forEach((n) => nodeMap.set(n.id, n));

    /* --------- radial layout: children fan out near their parent ---------- */
    const byId = new Map<string, { pos: THREE.Vector3; angle: number }>();
    const layer0 = evt.nodes.find((n) => n.layer === 0);
    if (layer0) byId.set(layer0.id, { pos: new THREE.Vector3(0, 0, 0), angle: 0 });

    const parentsOf = (id: string) => evt.edges.filter((e) => e.to === id);
    for (let layer = 1; layer <= 4; layer++) {
      const list = evt.nodes.filter((n) => n.layer === layer);
      const radius = 6.4 + (layer - 1) * 6.2;
      const z = -layer * 3.6;
      const baseAngles = list.map((n, i) => {
        const ps = parentsOf(n.id)
          .map((e) => byId.get(e.from)?.angle)
          .filter((v): v is number => v !== undefined);
        if (ps.length) {
          return ps.reduce((a, b) => a + b, 0) / ps.length;
        }
        return (i / list.length) * Math.PI * 2;
      });
      // sort by base angle, then distribute evenly in that order
      const order = list
        .map((n, i) => ({ n, a: baseAngles[i], i }))
        .sort((p, q) => p.a - q.a);
      const start = order.length ? order[0].a : 0;
      order.forEach((item, k) => {
        let angle = start + (k / order.length) * Math.PI * 2;
        if (order.length === 1) angle = start;
        const yy = Math.sin(angle * 3 + layer) * 0.7;
        const pos = new THREE.Vector3(Math.cos(angle) * radius, yy, z);
        byId.set(item.n.id, { pos, angle });
      });
    }

    /* ------------------------------ edges -------------------------------- */
    const epos: number[] = [];
    const et: number[] = [];
    const ecol: number[] = [];
    const ephase: number[] = [];
    const cA = new THREE.Color();
    const cB = new THREE.Color();
    evt.edges.forEach((e, i) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (!a || !b) return;
      const from = nodeMap.get(e.from);
      const to = nodeMap.get(e.to);
      cA.set(from?.tone || '#00E5FF');
      cB.set(to?.tone || '#00E5FF');
      const mid = a.pos.clone().add(b.pos).multiplyScalar(0.5);
      mid.z += 1.2 + e.strength * 1.6;
      const curve = new THREE.QuadraticBezierCurve3(a.pos, mid, b.pos);
      const pts = curve.getPoints(26);
      const phase = (i * 0.137) % 1;
      for (let k = 0; k < pts.length - 1; k++) {
        const p0 = pts[k];
        const p1 = pts[k + 1];
        epos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        et.push(k / (pts.length - 1), (k + 1) / (pts.length - 1));
        ecol.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b);
        ephase.push(phase, phase);
      }
    });
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(epos, 3));
    eg.setAttribute('aT', new THREE.Float32BufferAttribute(et, 1));
    eg.setAttribute('aColor', new THREE.Float32BufferAttribute(ecol, 3));
    eg.setAttribute('aPhase', new THREE.Float32BufferAttribute(ephase, 1));
    const em = new THREE.ShaderMaterial({
      vertexShader: EDGE_VERT,
      fragmentShader: EDGE_FRAG,
      uniforms: this.edgeUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.edgeMesh = new THREE.LineSegments(eg, em);
    this.group.add(this.edgeMesh);

    /* ------------------------------ nodes -------------------------------- */
    evt.nodes.forEach((n) => {
      const p = byId.get(n.id);
      if (!p) return;
      const isCore = n.layer === 0;
      const size = isCore ? 0.62 : n.layer === 1 ? 0.34 : n.layer === 4 ? 0.3 : 0.26;
      const color = new THREE.Color(n.tone || '#00E5FF');
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(size, 1),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }),
      );
      mesh.position.copy(p.pos);
      this.group.add(mesh);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color,
          transparent: true,
          opacity: isCore ? 0.95 : 0.55,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      glow.position.copy(p.pos);
      glow.scale.setScalar(isCore ? 9 : n.layer === 1 ? 4.2 : 3.2);
      this.group.add(glow);

      const label = this.labels.add(
        `<span class="node-label layer-${n.layer}${isCore ? ' is-core' : ''}">${n.label}</span>`,
        'event-label',
        () => this.focusNode(n.id),
      );
      this.labels.anchor(label, this.tmp.copy(p.pos).add(new THREE.Vector3(0, size + 0.75, 0)));

      this.nodeViews.push({ node: n, pos: p.pos.clone(), mesh, glow, label });
      if (isCore) this.coreHalo = glow;
    });

    /* --------------------------- shockwaves ------------------------------ */
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1, 1.09, 96),
        new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xa855f7 : 0x00e5ff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.position.z = 0.4;
      this.group.add(ring);
      this.shockRings.push(ring);
    }

    this.playIntro();
  }

  playIntro() {
    this.introTl?.kill();
    this.shockRings.forEach((r) => {
      r.scale.setScalar(0.6);
      (r.material as THREE.MeshBasicMaterial).opacity = 0;
    });
    const tl = gsap.timeline();
    this.shockRings.forEach((ring, i) => {
      tl.to(
        ring.scale,
        { x: 44, y: 44, duration: 2.6, ease: 'power2.out' },
        0.15 + i * 0.32,
      );
      tl.fromTo(
        (ring.material as THREE.MeshBasicMaterial),
        { opacity: 0.55 },
        { opacity: 0, duration: 2.6, ease: 'power1.out' },
        0.15 + i * 0.32,
      );
    });
    // nodes bloom outward along their radius
    this.nodeViews.forEach((v, i) => {
      v.mesh.scale.setScalar(0.001);
      tl.fromTo(
        v.mesh.scale,
        { x: 0.001, y: 0.001, z: 0.001 },
        { x: 1, y: 1, z: 1, duration: 0.7, ease: 'back.out(2.2)' },
        0.25 + i * 0.035,
      );
      v.glow.material.opacity = 0;
      tl.to(v.glow.material, { opacity: v.node.layer === 0 ? 0.95 : 0.55, duration: 0.8 }, 0.3 + i * 0.035);
    });
    this.introTl = tl;
  }

  focusNode(id: string | null) {
    this.focusId = id;
    if (!id) {
      this.nodeViews.forEach((v) => {
        gsap.to(v.mesh.material as THREE.MeshBasicMaterial, { opacity: 0.95, duration: 0.4 });
        gsap.to(v.glow.material, { opacity: v.node.layer === 0 ? 0.95 : 0.55, duration: 0.4 });
        v.label.setActive(false);
        v.label.el.style.opacity = '';
      });
      if (this.edgeMesh) gsap.to(this.edgeUniforms.uOpacity, { value: 1, duration: 0.4 });
      return;
    }
    const related = new Set<string>([id]);
    if (this.event) {
      this.event.edges.forEach((e) => {
        if (e.from === id) related.add(e.to);
        if (e.to === id) related.add(e.from);
      });
    }
    this.nodeViews.forEach((v) => {
      const on = related.has(v.node.id);
      gsap.to(v.mesh.material as THREE.MeshBasicMaterial, { opacity: on ? 0.98 : 0.14, duration: 0.4 });
      gsap.to(v.glow.material, { opacity: on ? 0.8 : 0.05, duration: 0.4 });
      v.label.el.style.opacity = on ? '' : '0.14';
      v.label.setActive(v.node.id === id);
    });
    if (this.edgeMesh) gsap.to(this.edgeUniforms.uOpacity, { value: 0.35, duration: 0.4 });
  }

  /** raycast event nodes — returns the id of the closest hit node */
  pick(raycaster: THREE.Raycaster): string | null {
    if (!this.group.visible || !this.nodeViews.length) return null;
    this.group.updateMatrixWorld();
    const hits = raycaster.intersectObjects(
      this.nodeViews.map((v) => v.mesh),
      false,
    );
    if (!hits.length) return null;
    const found = this.nodeViews.find((v) => v.mesh === hits[0].object);
    return found?.node.id ?? null;
  }

  setOpacity(v: number) {
    if (this.edgeMesh) gsap.to(this.edgeUniforms.uOpacity, { value: v, duration: 0.45 });
    this.nodeViews.forEach((n) => {
      gsap.to(n.mesh.material as THREE.MeshBasicMaterial, { opacity: 0.95 * v, duration: 0.45 });
      gsap.to(n.glow.material, { opacity: (n.node.layer === 0 ? 0.95 : 0.55) * v, duration: 0.45 });
      n.label.setVisible(v > 0.9);
    });
    this.group.visible = v > 0.01;
    this.labelLayer.style.display = v > 0.01 ? 'block' : 'none';
  }

  update(dt: number, t: number, camera: THREE.Camera, w: number, h: number) {
    if (!this.group.visible) return;
    this.edgeUniforms.uTime.value = t;
    this.pulse += dt;
    this.group.rotation.y = Math.sin(t * 0.12) * 0.16;
    this.group.rotation.x = Math.sin(t * 0.09) * 0.05;

    if (this.coreHalo) {
      const s = 9 + Math.sin(t * 2.2) * 1.2;
      this.coreHalo.scale.setScalar(s);
    }
    this.nodeViews.forEach((v) => {
      const s = 1 + Math.sin(t * 2.4 + v.pos.x) * 0.09;
      v.mesh.scale.setScalar(s);
      this.tmp.copy(v.pos).add(new THREE.Vector3(0, (v.node.layer === 0 ? 0.62 : 0.3) + 0.75, 0));
      this.labels.anchor(v.label, this.tmp);
    });
    this.labels.project(camera, w, h, 1);
  }
}

function makeGlowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
