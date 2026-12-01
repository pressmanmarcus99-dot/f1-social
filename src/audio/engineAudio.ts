export interface AudioState {
  rpm: number;
  redline: number;
  throttle: number;
  speed: number;
  /** 0..1 tyre squeal intensity. */
  squeal: number;
  /** True for cockpit/hood views (muffled, engine-dominant). */
  inside: boolean;
  /** 0..1 rumble when running on grass/gravel. */
  offTrack: number;
}

/**
 * Procedural audio with the Web Audio API: RPM-driven engine tone, wind, tyre
 * squeal, off-track rumble and one-shot impacts. A browser only allows audio
 * after a user gesture, so call `unlock()` from a key/click handler.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private osc1!: OscillatorNode;
  private osc2!: OscillatorNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private squealGain!: GainNode;
  private rumbleGain!: GainNode;
  private noise!: AudioBuffer;
  muted = false;

  get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  unlock(): void {
    try {
      if (!this.ctx) this.create();
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null; // audio is optional; the game keeps running without it
    }
  }

  private create(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned oscillators through a low-pass filter.
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.osc1.connect(this.engineFilter);
    this.osc2.connect(g2).connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.osc1.start();
    this.osc2.start();

    // Shared white-noise buffer for wind, squeal, rumble and impacts.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    const loop = (type: BiquadFilterType, freq: number, q: number): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return g;
    };
    this.windGain = loop('bandpass', 700, 0.5);
    this.squealGain = loop('bandpass', 1500, 9);
    this.rumbleGain = loop('lowpass', 220, 0.7);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  update(s: AudioState): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const f = (s.rpm / 60) * 2; // fundamental in Hz
    this.osc1.frequency.setTargetAtTime(f, t, 0.03);
    this.osc2.frequency.setTargetAtTime(f * 1.5, t, 0.03);
    const load = 0.45 + 0.55 * s.throttle;
    const cutoff = (500 + s.rpm * 0.25 + s.throttle * 1800) * (s.inside ? 0.55 : 1);
    this.engineFilter.frequency.setTargetAtTime(cutoff, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.1 + 0.22 * load * Math.min(1, s.rpm / s.redline + 0.2), t, 0.05);
    this.windGain.gain.setTargetAtTime(Math.min(0.35, (s.speed / 90) ** 2 * 0.35) * (s.inside ? 0.7 : 1), t, 0.1);
    this.squealGain.gain.setTargetAtTime(Math.min(1, s.squeal) * 0.12, t, 0.04);
    this.rumbleGain.gain.setTargetAtTime(s.offTrack * Math.min(1, s.speed / 20) * 0.5, t, 0.1);
  }

  /** One-shot thud for wall impacts; strength is the closing speed in m/s. */
  impact(strength: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 600 + strength * 40;
    const g = ctx.createGain();
    const peak = Math.min(1, strength / 25);
    g.gain.setValueAtTime(peak, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    src.connect(f).connect(g).connect(this.master);
    src.start(ctx.currentTime, Math.random());
    src.stop(ctx.currentTime + 0.5);
  }
}
