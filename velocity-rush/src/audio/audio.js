/**
 * Klang-Synthese mit der Web-Audio-API (keine Audiodateien nötig).
 *
 * Motor: Eine Schleife mit den Zündimpulsen eines Arbeitsspiels (720° Kurbelwelle)
 * wird mit drehzahlabhängiger Geschwindigkeit abgespielt. Feste Filter formen daraus
 * den Auspuffklang – so steigt die Tonhöhe mit der Drehzahl, die "Klangfarbe" des
 * Auspuffs bleibt aber wie bei einem echten Auto gleich.
 */
const REF_RPM = 1000;

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.muted = false;
    this.engine = null;
  }

  /** Muss aus einem Klick/Tastendruck heraus aufgerufen werden. */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { this.ctx = null; return; }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.noise = makeNoiseBuffer(ctx, 2);
    this.setupAmbient();
  }

  get ready() { return !!this.ctx; }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.setVolume(this.volume);
    return this.muted;
  }

  pause(on) {
    if (!this.ctx) return;
    if (on) this.ctx.suspend(); else this.ctx.resume();
  }

  // ---------------------------------------------------------------- Umgebung
  setupAmbient() {
    const ctx = this.ctx;
    const loopNoise = (filterType, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = 0.7 + Math.random() * 0.6;
      const f = ctx.createBiquadFilter();
      f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return { src, f, g };
    };
    this.squeal = loopNoise('bandpass', 950, 9);
    this.squeal2 = loopNoise('bandpass', 1500, 12);
    this.gravel = loopNoise('lowpass', 900, 0.7);
    this.rumble = loopNoise('lowpass', 180, 0.8);
    this.wind = loopNoise('bandpass', 600, 0.6);
    // Randstein-Rattern
    this.kerbOsc = ctx.createOscillator();
    this.kerbOsc.type = 'square';
    const kf = ctx.createBiquadFilter(); kf.type = 'lowpass'; kf.frequency.value = 260;
    this.kerbGain = ctx.createGain(); this.kerbGain.gain.value = 0;
    this.kerbOsc.connect(kf).connect(this.kerbGain).connect(this.master);
    this.kerbOsc.start();
  }

  // ---------------------------------------------------------------- Motor
  setEngine(def) {
    if (!this.ctx) return;
    if (this.engine) this.engine.stop();
    this.engine = new EngineSound(this.ctx, this.master, this.noise, def);
  }

  stopEngine() {
    if (this.engine) { this.engine.stop(); this.engine = null; }
    this.silenceAmbient();
  }

  silenceAmbient() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const n of [this.squeal, this.squeal2, this.gravel, this.rumble, this.wind]) n.g.gain.setTargetAtTime(0, t, 0.05);
    this.kerbGain.gain.setTargetAtTime(0, t, 0.05);
  }

  /** Jedes Bild aufrufen. */
  update(car) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const tc = 0.04;
    if (this.engine) this.engine.update(car, t);
    // Reifen
    let squeal = 0, loose = 0, kerb = 0, onGround = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      onGround++;
      const id = w.surface ? w.surface.id : 'asphalt';
      const slide = Math.min(1, Math.max(0, (w.combinedSlip - 0.75) * 1.3)) * Math.min(1, w.Fz / 2500);
      const spd = Math.min(1, Math.hypot(w.vy, w.omega * w.radius - w.vx) / 6);
      if (id === 'asphalt' || id === 'kerb') squeal += slide * (0.4 + 0.6 * spd);
      else loose += Math.min(1, car.speed / 25) * (0.5 + slide);
      if (id === 'kerb') kerb += 1;
    }
    squeal = Math.min(1, squeal / 2);
    loose = Math.min(1, loose / 4);
    const v = car.speed;
    this.squeal.g.gain.setTargetAtTime(squeal * 0.32, t, tc);
    this.squeal.f.frequency.setTargetAtTime(820 + squeal * 380 + Math.random() * 40, t, 0.05);
    this.squeal2.g.gain.setTargetAtTime(squeal * squeal * 0.16, t, tc);
    this.gravel.g.gain.setTargetAtTime(loose * 0.55, t, tc);
    this.gravel.f.frequency.setTargetAtTime(500 + Math.min(1500, v * 30), t, 0.1);
    this.rumble.g.gain.setTargetAtTime(onGround ? Math.min(0.45, v * 0.012) : 0, t, 0.08);
    this.wind.g.gain.setTargetAtTime(Math.min(0.5, v * v * 0.00009), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(350 + v * 14, t, 0.1);
    this.kerbOsc.frequency.setTargetAtTime(Math.max(20, v / 1.0), t, 0.05);
    this.kerbGain.gain.setTargetAtTime(kerb ? Math.min(0.2, v * 0.006) : 0, t, 0.03);
  }

  // ---------------------------------------------------------------- Effekte
  impact(strength) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = Math.min(1, strength);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.5 + Math.random() * 0.3;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600 + 2200 * s;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 + 0.75 * s, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18 + 0.4 * s);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.7);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.2);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.5 * s, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(og).connect(this.master);
    o.start(t); o.stop(t + 0.3);
  }

  beep(freq = 660, dur = 0.15, vol = 0.25) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.setTargetAtTime(0, t + dur * 0.8, 0.03);
    o.connect(f).connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.2);
  }

  chime(good = true) {
    this.beep(good ? 880 : 520, 0.09, 0.14);
    setTimeout(() => this.beep(good ? 1320 : 440, 0.14, 0.14), 90);
  }
}

// ---------------------------------------------------------------------------
class EngineSound {
  constructor(ctx, out, noise, def) {
    this.ctx = ctx;
    const e = def.engine;
    const snd = e.sound || {};
    this.def = def;
    this.idle = e.idleRpm;
    this.turbo = e.turbo || 0;
    this.cyl = e.cylinders || 4;
    this.lastThrottle = 0;
    this.lastGear = 0;

    const buf = makeEngineBuffer(ctx, this.cyl, snd);
    this.src = ctx.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    this.src.playbackRate.value = this.idle / REF_RPM;

    // Auspuffstrang: Verzerrung -> Resonanzen -> Tiefpass
    this.drive = ctx.createWaveShaper();
    this.drive.curve = makeDriveCurve(1.5 + (snd.rasp ?? 0.5) * 4);
    this.drive.oversample = '2x';
    const base = 105 * (snd.base ?? 1);
    const res1 = ctx.createBiquadFilter(); res1.type = 'peaking'; res1.frequency.value = base; res1.Q.value = 1.3; res1.gain.value = 9;
    const res2 = ctx.createBiquadFilter(); res2.type = 'peaking'; res2.frequency.value = base * 3.6; res2.Q.value = 1.6; res2.gain.value = 5;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.9; this.lp.frequency.value = 1200;
    this.exGain = ctx.createGain(); this.exGain.gain.value = 0.3;
    this.src.connect(this.drive).connect(res1).connect(res2).connect(this.lp).connect(this.exGain).connect(out);

    // Ansaug-/Mechanik-Anteil (hell)
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1800 * (snd.pitch ?? 1); hp.Q.value = 0.8;
    this.mechGain = ctx.createGain(); this.mechGain.gain.value = 0.05;
    this.src.connect(hp).connect(this.mechGain).connect(out);

    // Grundton für Volumen
    this.sub = ctx.createOscillator();
    this.sub.type = 'triangle';
    this.subGain = ctx.createGain(); this.subGain.gain.value = 0.08;
    this.sub.connect(this.subGain).connect(out);

    // Turbo-Pfeifen
    if (this.turbo > 0) {
      this.whistle = ctx.createOscillator();
      this.whistle.type = 'sine';
      this.whistleGain = ctx.createGain(); this.whistleGain.gain.value = 0;
      this.whistle.connect(this.whistleGain).connect(out);
      this.whistle.start();
      this.noise = noise;
      this.out = out;
    }
    this.src.start();
    this.sub.start();
  }

  update(car, t) {
    const rpm = Math.max(300, car.engine.rpm);
    const thr = car.engine.throttle ?? car.throttle ?? 0;
    const load = Math.max(0, Math.min(1, car.engine.load ?? thr));
    const tc = 0.025;
    this.src.playbackRate.setTargetAtTime(rpm / REF_RPM, t, 0.012);
    const fire = (rpm / 60) * (this.cyl / 2);
    this.sub.frequency.setTargetAtTime(fire / 2, t, 0.015);
    const on = Math.max(thr, load);
    this.lp.frequency.setTargetAtTime(700 + on * 3200 + rpm * 0.25, t, tc);
    this.exGain.gain.setTargetAtTime(0.16 + on * 0.34 + (rpm / 8000) * 0.12, t, tc);
    this.mechGain.gain.setTargetAtTime(0.02 + (rpm / 8000) * 0.07, t, tc);
    this.subGain.gain.setTargetAtTime(0.05 + on * 0.06, t, tc);
    if (this.turbo > 0) {
      const boost = car.engine.boost ?? 0;
      this.whistle.frequency.setTargetAtTime(1800 + boost * 4200 + rpm * 0.3, t, 0.05);
      this.whistleGain.gain.setTargetAtTime(boost * 0.035 * this.turbo, t, 0.05);
      // Abblasventil beim Gaswegnehmen unter Ladedruck
      if (this.lastThrottle > 0.6 && thr < 0.2 && boost > 0.45) this.blowOff(boost, t);
    }
    this.lastThrottle = thr;
  }

  blowOff(boost, t) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 1.2;
    f.frequency.setValueAtTime(2800, t);
    f.frequency.exponentialRampToValueAtTime(900, t + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18 * boost, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + 0.45);
  }

  stop() {
    const t = this.ctx.currentTime;
    for (const g of [this.exGain, this.mechGain, this.subGain, this.whistleGain]) if (g) g.gain.setTargetAtTime(0, t, 0.03);
    setTimeout(() => {
      try { this.src.stop(); this.sub.stop(); if (this.whistle) this.whistle.stop(); } catch (e) { /* schon gestoppt */ }
    }, 200);
  }
}

function makeNoiseBuffer(ctx, seconds) {
  const n = Math.round(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/**
 * Ein Arbeitsspiel (zwei Kurbelwellen-Umdrehungen) bei REF_RPM:
 * je Zylinder ein Zündimpuls (abklingender Druckstoß mit etwas Rauschen).
 */
function makeEngineBuffer(ctx, cyl, snd) {
  const sr = ctx.sampleRate;
  const cycle = 120 / REF_RPM; // Sekunden für 720°
  const n = Math.round(sr * cycle);
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  // Zündabstände: V8 mit Kreuzkurbelwelle leicht unregelmäßig (typisches Blubbern)
  const offsets = [];
  for (let k = 0; k < cyl; k++) {
    let o = k / cyl;
    if (cyl === 8) o += [0, 0.012, -0.01, 0.008, 0, -0.012, 0.01, -0.006][k];
    offsets.push(o);
  }
  const amps = offsets.map((_, k) => 0.8 + 0.4 * ((k * 7919) % 13) / 13);
  let seed = 12345;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const pitch = snd.pitch ?? 1;
  for (let k = 0; k < cyl; k++) {
    const start = Math.round(offsets[k] * n);
    const len = Math.round(sr * 0.02);
    for (let i = 0; i < len; i++) {
      const tt = i / sr;
      const env = Math.exp(-tt / 0.0035);
      const env2 = Math.exp(-tt / 0.009);
      const v = amps[k] * (
        env * (0.9 * Math.sin(2 * Math.PI * 310 * pitch * tt) + 0.35 * rnd()) +
        env2 * 0.55 * Math.sin(2 * Math.PI * 95 * tt)
      );
      d[(start + i) % n] += v;
    }
  }
  // Normieren
  let max = 0;
  for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(d[i]));
  for (let i = 0; i < n; i++) d[i] /= max || 1;
  return buf;
}

function makeDriveCurve(k) {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return c;
}
