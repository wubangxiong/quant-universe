import * as THREE from 'three';

/**
 * HTML label layer projected from 3D anchors. Keeps text crisp and avoids
 * per-particle DOM nodes (only a handful of labels exist).
 */
export interface LabelHandle {
  el: HTMLDivElement;
  setVisible(v: boolean): void;
  setActive(v: boolean): void;
}

interface Item {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  visible: boolean;
}

export class ScreenLabels {
  private layer: HTMLElement;
  private items: Item[] = [];
  private v = new THREE.Vector3();
  visible = true;

  constructor(layer: HTMLElement) {
    this.layer = layer;
  }

  add(html: string, className: string, onClick?: () => void): LabelHandle {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = html;
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.willChange = 'transform, opacity';
    el.style.pointerEvents = 'auto';
    if (onClick) {
      el.style.cursor = 'pointer';
      el.addEventListener('click', onClick);
    }
    this.layer.appendChild(el);
    const item: Item = { el, pos: new THREE.Vector3(), visible: true };
    this.items.push(item);
    return {
      el,
      setVisible: (v: boolean) => {
        item.visible = v;
        el.style.pointerEvents = v ? 'auto' : 'none';
        if (!v) el.style.opacity = '0';
      },
      setActive: (v: boolean) => {
        el.classList.toggle('is-active', v);
      },
    };
  }

  /** bind an existing item handle to a 3d anchor */
  anchor(handle: LabelHandle, pos: THREE.Vector3) {
    const item = this.items.find((i) => i.el === handle.el);
    if (item) item.pos.copy(pos);
  }

  project(camera: THREE.Camera, width: number, height: number, fade = 1) {
    for (const item of this.items) {
      this.v.copy(item.pos).project(camera);
      const behind = this.v.z > 1;
      const x = (this.v.x * 0.5 + 0.5) * width;
      const y = (-this.v.y * 0.5 + 0.5) * height;
      item.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      const depth = Math.max(0, Math.min(1, 1.15 - this.v.z * 0.55));
      const show = item.visible && !behind;
      item.el.style.opacity = show ? String((depth * fade).toFixed(3)) : '0';
    }
  }

  clear() {
    for (const i of this.items) i.el.remove();
    this.items = [];
  }
}
