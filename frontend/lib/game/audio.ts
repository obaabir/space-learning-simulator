// Procedural flight audio (Web Audio API; no recorded assets): countdown
// ticks and voice, ignition, engine roar and aerodynamic noise that fade with
// air density, and vacuum acoustics above the atmosphere (structure-borne
// hull rumble, RCS hiss, silence). Driven by the physics-core telemetry.

import type { FlightSample } from "./flight";

const SEA_LEVEL_DENSITY = 1.225;

function noiseBuffer(ctx: AudioContext, seconds: number, kind: "white" | "brown" | "crackle"): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === "white") d[i] = w;
    else if (kind === "brown") {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = Math.random() < 0.0016 ? w * 0.9 : d[Math.max(0, i - 1)] * 0.6; // sparse pops
  }
  return buf;
}

export class FlightAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private crackleGain!: GainNode;
  private rumbleGain!: GainNode;
  private rumbleFilter!: BiquadFilterNode;
  private aeroGain!: GainNode;
  private aeroFilter!: BiquadFilterNode;
  private white!: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private ignited = false;
  private nextRcs = 0;
  private stopped = false;

  /** Create/resume the audio graph. Call from a user gesture (browser autoplay rules). */
  start() {
    this.stopped = false;
    if (this.ctx) {
      void this.ctx.resume();
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setValueAtTime(0.9, this.ctx.currentTime);
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.white = noiseBuffer(ctx, 2, "white");

    const loop = (buf: AudioBuffer) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      this.sources.push(s);
      return s;
    };
    // Engine roar: brown noise through a density-dependent low-pass.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.frequency.value = 900;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    loop(noiseBuffer(ctx, 4, "brown")).connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    // Supersonic exhaust crackle.
    const crackleHp = ctx.createBiquadFilter();
    crackleHp.type = "highpass";
    crackleHp.frequency.value = 500;
    this.crackleGain = ctx.createGain();
    this.crackleGain.gain.value = 0;
    loop(noiseBuffer(ctx, 3, "crackle")).connect(crackleHp).connect(this.crackleGain).connect(this.master);
    // Low-frequency rumble (also the structure-borne vibration heard in vacuum).
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = "lowpass";
    this.rumbleFilter.frequency.value = 160;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    for (const f of [31, 47, 62]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(this.rumbleFilter);
      o.start();
      this.sources.push(o);
    }
    this.rumbleFilter.connect(this.rumbleGain).connect(this.master);
    // Aerodynamic rush, scaled by dynamic pressure.
    this.aeroFilter = ctx.createBiquadFilter();
    this.aeroFilter.type = "bandpass";
    this.aeroFilter.Q.value = 0.7;
    this.aeroFilter.frequency.value = 600;
    this.aeroGain = ctx.createGain();
    this.aeroGain.gain.value = 0;
    loop(this.white).connect(this.aeroFilter).connect(this.aeroGain).connect(this.master);
    this.ignited = false;
  }

  private beep(freq: number, dur: number, gain: number, when = 0) {
    const ctx = this.ctx;
    if (!ctx || this.stopped) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, gain: number, filter: BiquadFilterType, freq: number, q = 0.8) {
    const ctx = this.ctx;
    if (!ctx || this.stopped) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.white;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  private say(text: string) {
    if (this.stopped || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 0.85;
    u.volume = 0.9;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /male|david|daniel|guy/i.test(v.name)) ?? voices.find((v) => /^en/i.test(v.lang));
    if (en) u.voice = en;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  /** Countdown second n (n > 0). */
  countdown(n: number) {
    this.beep(n <= 3 ? 1180 : 980, 0.12, 0.35);
    this.say(n === 5 ? "T minus five" : String(n));
  }

  /** T−0: ignition transient, then the engines build up to full roar. */
  ignition() {
    const ctx = this.ctx;
    if (!ctx || this.stopped) return;
    this.beep(620, 0.5, 0.3);
    this.say("Ignition. Liftoff.");
    this.burst(1.6, 1.4, "lowpass", 220);
    this.ignited = true;
  }

  /** Pyrotechnic separation thump (stage, fairing). */
  pyro() {
    this.burst(0.35, 1.0, "lowpass", 380);
    this.beep(70, 0.3, 0.5);
  }

  /** Short cold-gas thruster hiss. */
  rcs(gain = 0.25) {
    this.burst(0.12 + Math.random() * 0.12, gain, "highpass", 2600, 0.5);
  }

  /** Telemetry update (about 10 Hz). */
  update(s: FlightSample) {
    const ctx = this.ctx;
    if (!ctx || this.stopped) return;
    const t = ctx.currentTime;
    const firing = this.ignited && s.thrust > 0;
    // Air factor on a log scale: 1 at sea level → 0 near 1e−4 kg/m³ (~65 km).
    const air = Math.min(1, Math.max(0, (Math.log10(Math.max(s.density, 1e-9) / SEA_LEVEL_DENSITY) + 4) / 4));
    const thrust = firing ? 1 : 0;
    const v = Math.hypot(s.v_east, s.v_north, s.v_up);
    const q = 0.5 * s.density * v * v;
    const ramp = (p: AudioParam, value: number) => p.setTargetAtTime(value, t, 0.15);
    ramp(this.engineGain.gain, thrust * (0.06 + 0.9 * air));
    ramp(this.engineFilter.frequency, 140 + 1300 * air);
    ramp(this.crackleGain.gain, thrust * air * (s.mach > 0.6 ? 0.55 : 0.3));
    // In vacuum only structure-borne vibration reaches the listener: a muffled rumble.
    ramp(this.rumbleGain.gain, thrust * (0.12 + 0.18 * air));
    ramp(this.rumbleFilter.frequency, 70 + 120 * air);
    ramp(this.aeroGain.gain, Math.min(0.5, q / 40000) * air);
    ramp(this.aeroFilter.frequency, 300 + Math.min(2200, v * 2));
    // Coasting above the atmosphere: near silence, occasional attitude-control puffs.
    if (!firing && air < 0.05 && s.up > 60000 && t > this.nextRcs) {
      this.rcs(0.12 + Math.random() * 0.1);
      this.nextRcs = t + 2.5 + Math.random() * 4;
    }
  }

  /** Fade everything out (end of flight or leaving the page). */
  stop() {
    this.stopped = true;
    this.ignited = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    const ctx = this.ctx;
    if (!ctx) return;
    this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    for (const g of [this.engineGain, this.crackleGain, this.rumbleGain, this.aeroGain]) g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  }

  dispose() {
    this.stop();
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    this.sources = [];
    void this.ctx?.close();
    this.ctx = null;
  }
}
