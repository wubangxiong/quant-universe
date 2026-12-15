/**
 * Tiny original synthesizer — zero audio assets, everything is generated with
 * Web Audio oscillators + filtered noise. Can be muted at any time.
 */
export type SoundKind =
  | 'hover'
  | 'select'
  | 'blast'
  | 'scan'
  | 'lock'
  | 'shock'
  | 'tick'
  | 'whoosh'
  | 'success'
  | 'ui';

export class AudioEngine {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  /** must be called from a user gesture the first time */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.32;
    this.master.connect(this.ctx.destination);

    // 1s of white noise, reused by all noise-based effects
    const len = Math.floor(this.ctx.sampleRate * 1);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v ? 0.32 : 0, this.ctx.currentTime, 0.04);
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
  }

  play(kind: SoundKind) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    switch (kind) {
      case 'hover':
        this.tone(1240, t, 0.045, 0.05, 'sine', 0.4);
        break;
      case 'ui':
        this.tone(720, t, 0.06, 0.06, 'square', 1.4);
        break;
      case 'select':
        this.tone(660, t, 0.1, 0.12, 'sine');
        this.tone(1320, t + 0.05, 0.1, 0.1, 'sine');
        break;
      case 'tick':
        this.tone(2400, t, 0.02, 0.03, 'square', 2.2);
        break;
      case 'lock':
        this.tone(980, t, 0.16, 0.12, 'triangle');
        this.tone(1460, t + 0.06, 0.14, 0.09, 'sine');
        this.tone(220, t, 0.2, 0.08, 'sine');
        break;
      case 'blast':
        this.noise(t, 0.5, 900, 120, 0.5);
        this.sweep(140, 42, t, 0.7, 0.5, 'sine');
        break;
      case 'scan':
        this.sweep(320, 1500, t, 0.55, 0.09, 'sine');
        this.sweep(640, 3000, t + 0.02, 0.5, 0.05, 'triangle');
        break;
      case 'shock':
        this.noise(t, 0.9, 2000, 90, 0.6);
        this.sweep(120, 34, t, 1.5, 0.55, 'sine');
        this.tone(48, t, 1.2, 0.3, 'sine');
        break;
      case 'whoosh':
        this.noise(t, 0.7, 300, 2600, 0.22, true);
        break;
      case 'success':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          this.tone(f, t + i * 0.08, 0.3, 0.09, 'triangle'),
        );
        break;
    }
  }

  private tone(
    freq: number,
    when: number,
    dur: number,
    gain: number,
    type: OscillatorType,
    attack = 0.004,
  ) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  private sweep(
    from: number,
    to: number,
    when: number,
    dur: number,
    gain: number,
    type: OscillatorType,
  ) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  private noise(
    when: number,
    dur: number,
    filterFrom: number,
    filterTo: number,
    gain: number,
    rising = false,
  ) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(filterFrom, when);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, filterTo), when + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), when + dur * (rising ? 0.6 : 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(when);
    src.stop(when + dur + 0.02);
  }
}

export const audio = new AudioEngine();
