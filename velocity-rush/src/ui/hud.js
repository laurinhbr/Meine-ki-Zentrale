/**
 * Anzeigen während der Fahrt: Zeit, Zwischenzeiten, Drehzahlmesser mit Tacho
 * und Gang, Kontrollleuchten sowie die Telemetrie-Ansicht.
 */
const $ = (id) => document.getElementById(id);

export function formatTime(t, { sign = false } = {}) {
  if (t == null || !Number.isFinite(t)) return '–:––.–––';
  const neg = t < 0;
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  const s = a - m * 60;
  const str = (m > 0 ? `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}` : s.toFixed(3));
  if (sign) return (neg ? '−' : '+') + str;
  return (neg ? '−' : '') + (m > 0 ? str : `0:${s < 10 ? '0' : ''}${s.toFixed(3)}`);
}

export const MEDAL_NAMES = { gold: 'Gold', silver: 'Silber', bronze: 'Bronze', none: 'Keine Medaille' };

export function medalFor(time, medals) {
  if (!medals || time == null) return 'none';
  if (time <= medals.gold) return 'gold';
  if (time <= medals.silver) return 'silver';
  if (time <= medals.bronze) return 'bronze';
  return 'none';
}

export class Hud {
  constructor() {
    this.el = $('hud');
    this.timer = $('timer');
    this.delta = $('delta');
    this.cpInfo = $('cpInfo');
    this.left = $('hudLeft');
    this.countdown = $('countdown');
    this.toastEl = $('toast');
    this.measure = $('measure');
    this.gauge = $('gauge');
    this.gctx = this.gauge.getContext('2d');
    this.tele = $('telemetry');
    this.tctx = this.tele.getContext('2d');
    this.lamps = { tcs: $('lampTcs'), abs: $('lampAbs'), hb: $('lampHb') };
    this.toastTimer = 0;
    this.deltaTimer = 0;
    this.history = []; // für Telemetrie-Diagramme
    this.gTrail = [];
    this.teleAcc = 0;
    this.showTelemetry = false;
  }

  show(on) { this.el.classList.toggle('hidden', !on); }

  setTelemetry(on) {
    this.showTelemetry = on;
    this.tele.classList.toggle('hidden', !on);
  }

  setInfo(html) { this.left.innerHTML = html; }

  setTimer(t) { this.timer.textContent = formatTime(t); }
  setTimerVisible(on) { $('hudTop').style.visibility = on ? 'visible' : 'hidden'; }

  setCheckpoints(done, total) {
    this.cpInfo.innerHTML = total ? `<span>Checkpoint ${done} / ${total}</span>` : '';
  }

  showDelta(d) {
    if (d == null) { this.delta.textContent = ''; return; }
    this.delta.textContent = formatTime(d, { sign: true });
    this.delta.className = d <= 0 ? 'good' : 'bad';
    this.deltaTimer = 3.5;
  }

  setCountdown(text) { this.countdown.textContent = text ?? ''; }

  toast(text, seconds = 2) {
    this.toastEl.innerHTML = text;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }

  setMeasure(html) {
    this.measure.classList.toggle('hidden', !html);
    if (html) this.measure.innerHTML = html;
  }

  tick(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.deltaTimer > 0) {
      this.deltaTimer -= dt;
      if (this.deltaTimer <= 0) this.delta.textContent = '';
    }
  }

  updateLamps(car) {
    const s = car.settings;
    this.lamps.tcs.className = 'lamp' + (car.tcsActive ? ' on' : '') + (s.tcs ? '' : ' off');
    this.lamps.abs.className = 'lamp' + (car.absActive ? ' on' : '') + (s.abs ? '' : ' off');
    this.lamps.hb.className = 'lamp' + (car.input.handbrake > 0.1 ? ' on' : '');
  }

  // ------------------------------------------------------------------ Tacho
  drawGauge(car) {
    const c = this.gctx, W = 480, cx = 240, cy = 250, R = 205;
    c.clearRect(0, 0, W, W);
    const eng = car.def.engine;
    const maxRpm = Math.ceil((eng.limiterRpm + 300) / 1000) * 1000;
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const ang = (rpm) => a0 + (a1 - a0) * Math.min(1, Math.max(0, rpm / maxRpm));
    // Hintergrund
    c.beginPath(); c.arc(cx, cy, R + 14, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8,10,14,0.72)'; c.fill();
    // Roter Bereich
    c.lineWidth = 16;
    c.beginPath(); c.arc(cx, cy, R - 10, ang(eng.redlineRpm), a1);
    c.strokeStyle = 'rgba(255,70,60,0.85)'; c.stroke();
    // Drehzahl-Bogen
    const rpm = car.engine.rpm;
    const shift = rpm > car.def.transmission.upshiftRpm - 250;
    c.beginPath(); c.arc(cx, cy, R - 10, a0, ang(rpm));
    c.strokeStyle = shift ? '#ff4a3a' : '#ff8a3a'; c.lineWidth = 16; c.stroke();
    // Skala
    c.lineWidth = 3;
    c.fillStyle = '#cfd6df';
    c.font = '700 26px system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let r = 0; r <= maxRpm; r += 500) {
      const a = ang(r), major = r % 1000 === 0;
      const r0 = R - (major ? 40 : 30), r1 = R - 22;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.strokeStyle = r >= eng.redlineRpm ? '#ff6a5a' : 'rgba(255,255,255,0.7)';
      c.stroke();
      if (major) c.fillText(String(r / 1000), cx + Math.cos(a) * (R - 64), cy + Math.sin(a) * (R - 64));
    }
    // Nadel
    const a = ang(rpm);
    c.beginPath();
    c.moveTo(cx - Math.cos(a) * 18, cy - Math.sin(a) * 18);
    c.lineTo(cx + Math.cos(a) * (R - 26), cy + Math.sin(a) * (R - 26));
    c.strokeStyle = '#ff5a2a'; c.lineWidth = 6; c.lineCap = 'round'; c.stroke();
    c.beginPath(); c.arc(cx, cy, 14, 0, Math.PI * 2); c.fillStyle = '#20242c'; c.fill();
    // Gang
    const g = car.gearbox.gear;
    const shifting = car.gearbox.shiftTimer > 0;
    c.fillStyle = shift ? '#ff4a3a' : '#ffffff';
    c.font = 'italic 900 92px system-ui, sans-serif';
    c.fillText(g < 0 ? 'R' : g === 0 ? 'N' : String(g), cx, cy - 6);
    if (shifting) { c.fillStyle = 'rgba(255,255,255,0.4)'; c.font = '700 20px system-ui'; c.fillText('·', cx + 52, cy - 40); }
    // Geschwindigkeit
    c.fillStyle = '#ffffff';
    c.font = '800 54px system-ui, sans-serif';
    c.fillText(String(Math.round(Math.abs(car.forwardSpeed) * 3.6)), cx, cy + 92);
    c.fillStyle = '#9aa3b2';
    c.font = '700 20px system-ui, sans-serif';
    c.fillText('km/h', cx, cy + 130);
    c.fillText('× 1000 U/min', cx, cy + 165);
    // Ladedruck
    if (eng.turbo) {
      const b = car.engine.boost || 0;
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(cx - 60, cy + 46, 120, 6);
      c.fillStyle = '#2fb0ff';
      c.fillRect(cx - 60, cy + 46, 120 * b, 6);
    }
  }

  // ------------------------------------------------------------- Telemetrie
  drawTelemetry(car, dt) {
    // Verlauf für Diagramme
    this.history.push({ thr: car.input.throttle, brk: car.input.brake, steer: car.input.steer, v: car.speed, rpm: car.engine.rpm });
    if (this.history.length > 480) this.history.shift();
    this.gTrail.push({ x: car.gForceSmooth.x, z: car.gForceSmooth.z });
    if (this.gTrail.length > 90) this.gTrail.shift();
    if (!this.showTelemetry) return;
    this.teleAcc += dt;
    if (this.teleAcc < 1 / 30) return;
    this.teleAcc = 0;

    const c = this.tctx, W = 720, H = 940;
    c.clearRect(0, 0, W, H);
    c.font = '700 22px system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.fillStyle = '#9aa3b2';
    c.textAlign = 'left';
    c.fillText('TELEMETRIE', 24, 30);

    // --- G-Kreis ---
    const gx = 160, gy = 210, gr = 120, gmax = 1.6;
    c.strokeStyle = 'rgba(255,255,255,0.15)'; c.lineWidth = 2;
    for (const k of [0.5, 1.0, 1.5]) { c.beginPath(); c.arc(gx, gy, gr * k / gmax, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(gx - gr, gy); c.lineTo(gx + gr, gy); c.moveTo(gx, gy - gr); c.lineTo(gx, gy + gr); c.stroke();
    c.fillStyle = '#6b7381'; c.font = '600 16px system-ui'; c.textAlign = 'center';
    c.fillText('1 g', gx + gr / gmax + 14, gy - 10);
    c.fillText('Bremsen', gx, gy + gr + 16);
    c.fillText('Beschl.', gx, gy - gr - 14);
    // Spur
    this.gTrail.forEach((p, i) => {
      const x = gx - (p.x / gmax) * gr, y = gy - (p.z / gmax) * gr;
      c.fillStyle = `rgba(47,176,255,${(i / this.gTrail.length) * 0.6})`;
      c.fillRect(x - 2, y - 2, 4, 4);
    });
    const gf = car.gForceSmooth;
    const px = gx - (gf.x / gmax) * gr, py = gy - (gf.z / gmax) * gr;
    c.beginPath(); c.arc(px, py, 9, 0, Math.PI * 2); c.fillStyle = '#ff5a2a'; c.fill();
    c.textAlign = 'left'; c.fillStyle = '#eef1f5'; c.font = '700 20px system-ui';
    c.fillText(`quer ${Math.abs(gf.x).toFixed(2)} g`, 24, 372);
    c.fillText(`längs ${gf.z.toFixed(2)} g`, 24, 400);
    c.fillText(`vertikal ${gf.y.toFixed(2)} g`, 175, 372);

    // --- Fahrzeug-Infos rechts ---
    const info = [
      ['Tempo', `${(car.speed * 3.6).toFixed(0)} km/h`],
      ['Drehzahl', `${Math.round(car.engine.rpm)} U/min`],
      ['Gang', car.gearbox.gear < 0 ? 'R' : String(car.gearbox.gear)],
      ['Schwimmwinkel', `${(car.bodySlipAngle * 57.3).toFixed(1)}°`],
      ['Gierrate', `${(car.angVel.dot(car.up) * 57.3).toFixed(0)} °/s`],
      ['Lenkwinkel', `${(car.steerAngle * 57.3).toFixed(1)}° / max ${((car.maxSteerNow || 0) * 57.3).toFixed(1)}°`],
      ['Motormoment', `${Math.round((car.engine.load || 0) * car.engine.peakTorque)} Nm`],
    ];
    if (car.def.engine.turbo) info.push(['Ladedruck', `${Math.round((car.engine.boost || 0) * 100)} %`]);
    c.font = '600 17px system-ui';
    info.forEach(([k, v], i) => {
      c.fillStyle = '#8f98a6'; c.fillText(k, 330, 80 + i * 36);
      c.fillStyle = '#eef1f5'; c.font = '700 19px system-ui'; c.fillText(v, 470, 80 + i * 36); c.font = '600 17px system-ui';
    });

    // --- Räder (Draufsicht) ---
    const baseY = 430;
    c.fillStyle = '#9aa3b2'; c.font = '700 18px system-ui';
    c.fillText('RÄDER  (Last · Schlupf · Schräglauf · Federweg)', 24, baseY);
    const order = [0, 1, 2, 3]; // VL, VR, HL, HR
    const pos = { 0: [24, baseY + 22], 1: [372, baseY + 22], 2: [24, baseY + 182], 3: [372, baseY + 182] };
    const staticLoad = car.mass * 9.81 / 4;
    for (const i of order) {
      const w = car.wheels[i];
      const [x, y] = pos[i];
      const bw = 324, bh = 150;
      c.fillStyle = 'rgba(255,255,255,0.04)';
      c.fillRect(x, y, bw, bh);
      c.fillStyle = '#eef1f5'; c.font = '800 19px system-ui';
      c.fillText(w.name, x + 12, y + 20);
      c.font = '600 15px system-ui'; c.fillStyle = '#8f98a6';
      const surf = w.contact ? (w.surface ? w.surface.name : '') : 'in der Luft';
      c.fillText(surf, x + 60, y + 20);
      // Last
      const load = w.contact ? w.Fz : 0;
      bar(c, x + 12, y + 44, bw - 24, 'Last', `${(load / 1000).toFixed(2)} kN`, Math.min(1, load / (staticLoad * 2.2)), load > staticLoad ? '#ff8a3a' : '#3fd28b');
      // Längsschlupf
      bar(c, x + 12, y + 78, bw - 24, 'Schlupf', `${(w.slipRatio * 100).toFixed(0)} %`, Math.min(1, Math.abs(w.slipRatio) / 0.3), Math.abs(w.slipRatio) > 0.15 ? '#ff5c5c' : '#2fb0ff');
      // Schräglauf
      bar(c, x + 12, y + 112, (bw - 24) / 2 - 6, 'Schräglauf', `${(w.slipAngle * 57.3).toFixed(1)}°`, Math.min(1, Math.abs(w.slipAngle) / 0.25), Math.abs(w.combinedSlip) > 1 ? '#ff5c5c' : '#c58bff');
      bar(c, x + 12 + (bw - 24) / 2 + 6, y + 112, (bw - 24) / 2 - 6, 'Feder', `${Math.round(Math.min(1.5, w.compression / w.maxCompression) * 100)} %`, Math.min(1, w.compression / w.maxCompression), w.compression > w.maxCompression ? '#ff5c5c' : '#f2c94c');
    }

    // --- Verlauf Pedale/Lenkung ---
    const gy0 = 810, gh = 100, gw = 672;
    c.fillStyle = 'rgba(255,255,255,0.04)'; c.fillRect(24, gy0, gw, gh);
    const plot = (key, color, scale = 1, center = false) => {
      c.beginPath();
      const n = this.history.length;
      this.history.forEach((h, i) => {
        const x = 24 + (i / 479) * gw + (480 - n) / 479 * gw;
        let v = h[key] * scale;
        const y = center ? gy0 + gh / 2 - v * gh / 2 : gy0 + gh - v * gh;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      });
      c.strokeStyle = color; c.lineWidth = 2.5; c.stroke();
    };
    plot('v', 'rgba(255,255,255,0.6)', 1 / 90);
    plot('thr', '#3fd28b');
    plot('brk', '#ff5c5c');
    plot('steer', '#2fb0ff', 1, true);
    c.font = '600 15px system-ui';
    c.fillStyle = '#3fd28b'; c.fillText('Gas', 24, gy0 + gh + 18);
    c.fillStyle = '#ff5c5c'; c.fillText('Bremse', 70, gy0 + gh + 18);
    c.fillStyle = '#2fb0ff'; c.fillText('Lenkung', 140, gy0 + gh + 18);
    c.fillStyle = '#c8ced8'; c.fillText('Tempo (letzte 8 s)', 220, gy0 + gh + 18);
  }
}

function bar(c, x, y, w, label, value, frac, color) {
  c.font = '600 14px system-ui'; c.fillStyle = '#8f98a6';
  c.fillText(label, x, y);
  c.textAlign = 'right'; c.fillStyle = '#eef1f5'; c.fillText(value, x + w, y); c.textAlign = 'left';
  c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(x, y + 10, w, 8);
  c.fillStyle = color; c.fillRect(x, y + 10, w * Math.max(0, frac), 8);
}
