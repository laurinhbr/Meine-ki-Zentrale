/**
 * Streckengenerator: erzeugt aus einer Segmentbeschreibung (Geraden, Kurven,
 * Höhen, Querneigung, Beläge) die Mittellinie, Querschnitte, Kollisionsdreiecke
 * je Belag sowie Positionen für Checkpoints, Rampen, Barrieren und Deko.
 *
 * Reine Datenerzeugung (ohne Grafik) – läuft daher auch in Node für Tests.
 */
import { Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const DS = 2; // Abtastabstand der Mittellinie (m)

export function buildTrack(def) {
  const samples = traceCenterline(def);
  const N = samples.length;
  const length = samples[N - 1].s + DS;

  // ---- Höhenprofil (monotone kubische Interpolation der Segment-Endhöhen) ----
  const keys = [{ s: 0, y: def.startY ?? 0 }];
  for (const seg of def.segments) {
    if (seg.y !== undefined) keys.push({ s: seg._sEnd, y: seg.y });
  }
  if (Math.abs(keys[keys.length - 1].s - length) > 1e-3) keys.push({ s: length, y: keys[0].y });
  else keys[keys.length - 1].y = keys[0].y;
  const elev = monotoneCubic(keys);

  // ---- Zielwerte pro Abtastpunkt ----
  const bankT = new Float64Array(N), widthT = new Float64Array(N);
  const shLT = new Float64Array(N), shRT = new Float64Array(N);
  const kerbLT = new Float64Array(N), kerbRT = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const seg = samples[i].seg;
    const turn = seg.type === 'arc' ? Math.sign(seg.angle) : 0; // + = links
    const bank = (seg.bank ?? 0) * Math.PI / 180;
    bankT[i] = turn ? -turn * bank : 0; // Kurvenneigung: äußere Seite höher
    widthT[i] = seg.width ?? def.width;
    const sh = def.shoulder;
    shLT[i] = seg.shoulderL?.width ?? sh.width;
    shRT[i] = seg.shoulderR?.width ?? sh.width;
    const kerb = seg.kerbs ?? (seg.type === 'arc' ? def.kerbWidth : 0);
    kerbLT[i] = kerb;
    kerbRT[i] = kerb;
  }
  const bank = smoothPeriodic(bankT, Math.round(28 / DS));
  const width = smoothPeriodic(widthT, Math.round(20 / DS));
  const shL = smoothPeriodic(shLT, Math.round(10 / DS));
  const shR = smoothPeriodic(shRT, Math.round(10 / DS));
  const kerbL = smoothPeriodic(kerbLT, Math.round(6 / DS));
  const kerbR = smoothPeriodic(kerbRT, Math.round(6 / DS));

  // ---- Mittellinie in 3D (Mindesthöhe, damit die Fahrbahn über dem Boden liegt) ----
  // Nur die tiefer liegende Kurveninnenseite muss über dem Gelände bleiben.
  // Die nötige Anhebung wird breit geglättet, damit keine Buckel entstehen.
  const base = new Float64Array(N), lift = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const lowLeft = bank[i] < 0;
    const hwLow = width[i] / 2 + (lowLeft ? kerbL[i] + shL[i] : kerbR[i] + shR[i]);
    base[i] = elev(samples[i].s) + 0.12;
    lift[i] = Math.max(0, hwLow * Math.abs(Math.sin(bank[i])) + 0.12 - base[i]);
  }
  const liftR = Math.round(16 / DS);
  const liftS = smoothPeriodic(slidingMax(lift, 2 * liftR), liftR);
  const yRaw = new Float64Array(N);
  for (let i = 0; i < N; i++) yRaw[i] = base[i] + liftS[i];
  const ys = smoothPeriodic(yRaw, Math.round(8 / DS));

  const frames = [];
  for (let i = 0; i < N; i++) {
    const p = new Vector3(samples[i].x, ys[i], samples[i].z);
    frames.push({ i, s: samples[i].s, p, seg: samples[i].seg });
  }
  for (let i = 0; i < N; i++) {
    const a = frames[(i - 1 + N) % N].p, b = frames[(i + 1) % N].p;
    const T = new Vector3().subVectors(b, a).normalize();
    const L0 = new Vector3().crossVectors(UP, T).normalize();
    const phi = bank[i];
    const L = L0.clone().multiplyScalar(Math.cos(phi)).addScaledVector(UP, Math.sin(phi)).normalize();
    const Nn = new Vector3().crossVectors(T, L).normalize();
    Object.assign(frames[i], {
      T, L0, L, N: Nn, bank: phi, hw: width[i] / 2,
      kerbL: kerbL[i] > 0.15 ? kerbL[i] : 0, kerbR: kerbR[i] > 0.15 ? kerbR[i] : 0,
      shL: shL[i], shR: shR[i],
      surface: frames[i].seg.surface ?? 'asphalt',
      shSurfL: frames[i].seg.shoulderL?.surface ?? def.shoulder.surface,
      shSurfR: frames[i].seg.shoulderR?.surface ?? def.shoulder.surface,
    });
  }

  // ---- Querschnittspunkte ----
  for (const f of frames) {
    const at = (u, drop = 0) => f.p.clone().addScaledVector(f.L, u).addScaledVector(UP, -drop);
    const uRoadL = f.hw, uRoadR = -f.hw;
    const uKerbL = f.hw + f.kerbL, uKerbR = -f.hw - f.kerbR;
    const uOutL = uKerbL + f.shL, uOutR = uKerbR - f.shR;
    f.pts = {
      outL: at(uOutL, Math.min(0.3, f.shL * 0.035)),
      kerbL: at(uKerbL),
      roadL: at(uRoadL),
      roadR: at(uRoadR),
      kerbR: at(uKerbR),
      outR: at(uOutR, Math.min(0.3, f.shR * 0.035)),
    };
    // Böschung bis zum Boden (Neigung 1 : slope)
    const slope = def.embankmentSlope ?? 1.6;
    const gy = -0.05;
    for (const side of ['L', 'R']) {
      const top = f.pts['out' + side];
      const h = Math.max(0, top.y - gy);
      const dir = side === 'L' ? f.L0 : f.L0.clone().negate();
      f.pts['ground' + side] = top.clone().addScaledVector(dir, h * slope).setY(gy);
    }
  }

  // ---- Dreiecke je Belag (für Kollision und Darstellung) ----
  const surfaces = {}; // id -> { positions[], uvs[], indices[] }
  const getBuf = (id) => (surfaces[id] ||= { positions: [], uvs: [], indices: [] });
  const strip = (id, keyA, keyB, uA, uB, vScale) => {
    for (let i = 0; i < N; i++) {
      const f0 = frames[i], f1 = frames[(i + 1) % N];
      const sid = typeof id === 'function' ? id(f0) : id;
      if (!sid) continue;
      const a0 = f0.pts[keyA], b0 = f0.pts[keyB], a1 = f1.pts[keyA], b1 = f1.pts[keyB];
      if (a0.distanceTo(b0) < 0.05 && a1.distanceTo(b1) < 0.05) continue;
      const buf = getBuf(sid);
      const base = buf.positions.length / 3;
      const v0 = f0.s / vScale, v1 = (i + 1 === N ? length : f1.s) / vScale;
      const uu = (u) => (typeof u === 'function' ? u : () => u);
      buf.positions.push(a0.x, a0.y, a0.z, b0.x, b0.y, b0.z, a1.x, a1.y, a1.z, b1.x, b1.y, b1.z);
      buf.uvs.push(uu(uA)(f0), v0, uu(uB)(f0), v0, uu(uA)(f1), v1, uu(uB)(f1), v1);
      // Dreiecke so orientiert, dass die Normale nach oben/außen zeigt
      buf.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };
  // Fahrbahn: von rechts nach links (u 0..1)
  strip((f) => f.surface, 'roadR', 'roadL', 0, 1, 10);
  strip('kerb', 'kerbR', 'roadR', 0, 1, 4);
  strip('kerb', 'roadL', 'kerbL', 0, 1, 4);
  strip((f) => f.shSurfR, 'outR', 'kerbR', 0, (f) => (f.shR + f.kerbR) / 4, 6);
  strip((f) => f.shSurfL, 'kerbL', 'outL', 0, (f) => (f.shL + f.kerbL) / 4, 6);
  strip('embankment', 'groundR', 'outR', 0, 1, 6);
  strip('embankment', 'outL', 'groundL', 0, 1, 6);

  // ---- Checkpoints, Start ----
  const checkpoints = [];
  for (const seg of def.segments) {
    if (seg.checkpoint) checkpoints.push(frameAtS(frames, length, seg._sEnd - 6));
  }
  const start = frameAtS(frames, length, def.startS);

  // ---- Sprungrampen ----
  const kickers = [];
  for (const seg of def.segments) {
    if (!seg.kicker) continue;
    const k = seg.kicker;
    const s0 = seg._sStart + k.at;
    kickers.push(buildKicker(frames, length, s0, k));
  }

  // ---- Barrieren (Mauern / Reifenstapel) ----
  const barriers = [];
  for (const seg of def.segments) {
    if (!seg.walls) continue;
    for (const w of seg.walls) {
      const side = w.side === 'outer' ? (seg.angle > 0 ? 'R' : 'L') : w.side === 'inner' ? (seg.angle > 0 ? 'L' : 'R') : w.side;
      const s0 = seg._sStart + (w.from ?? 0);
      const s1 = seg._sStart + (w.to ?? (seg._sEnd - seg._sStart));
      const step = w.type === 'tires' ? 1.6 : 4;
      for (let s = s0; s < s1 - 0.1; s += step) {
        const fa = frameAtS(frames, length, s);
        const fb = frameAtS(frames, length, Math.min(s + step, s1));
        const key = 'out' + side;
        const off = (w.offset ?? 0.4) * (side === 'L' ? 1 : -1);
        const pa = fa.pts[key].clone().addScaledVector(fa.L0, off);
        const pb = fb.pts[key].clone().addScaledVector(fb.L0, off);
        const mid = pa.clone().add(pb).multiplyScalar(0.5);
        const len = pa.distanceTo(pb);
        const yaw = Math.atan2(pb.x - pa.x, pb.z - pa.z);
        barriers.push({ type: w.type ?? 'wall', pos: mid, yaw, length: len + 0.05, height: w.type === 'tires' ? 0.9 : 1.1, thickness: w.type === 'tires' ? 1.1 : 0.6 });
      }
    }
  }

  const track = {
    def, frames, length, surfaces, checkpoints, start, kickers, barriers,
    // Spatial-Hash der Mittellinie für schnelle Abstandsabfragen
    grid: buildGrid(frames),
  };
  track.project = (pos, hint) => projectOnTrack(track, pos, hint);
  track.frameAt = (s) => frameAtS(frames, length, s);
  track.distanceToCenterline = (x, z) => nearestDistance(track, x, z);
  return track;
}

// ---------------------------------------------------------------------
//  Mittellinie per "Schildkröten"-Verfahren aus Geraden und Kreisbögen
// ---------------------------------------------------------------------
function traceCenterline(def) {
  let x = def.start.x, z = def.start.z;
  let psi = def.start.heading; // Richtung = (cos psi, sin psi) in (x, z)
  const samples = [];
  let s = 0;
  const dir = (a) => ({ x: Math.cos(a), z: Math.sin(a) });
  const leftOf = (a) => ({ x: Math.sin(a), z: -Math.cos(a) });
  let carry = 0; // Rest bis zum nächsten Abtastpunkt
  for (const seg of def.segments) {
    seg._sStart = s;
    if (seg.type === 'straightTo') {
      const d = dir(psi);
      const comp = seg.axis === 'x' ? d.x : d.z;
      const cur = seg.axis === 'x' ? x : z;
      seg.length = (seg.value - cur) / comp;
      seg.type = 'straight';
    }
    if (seg.type === 'straight') {
      const d = dir(psi);
      const L = seg.length;
      let t = carry;
      while (t < L - 1e-9) {
        samples.push({ x: x + d.x * t, z: z + d.z * t, psi, s: s + t, seg });
        t += DS;
      }
      carry = t - L;
      x += d.x * L; z += d.z * L; s += L;
    } else if (seg.type === 'arc') {
      const a = seg.angle * Math.PI / 180; // + = links
      const R = seg.radius;
      const sg = Math.sign(a);
      const lf = leftOf(psi);
      const cx = x + lf.x * R * sg, cz = z + lf.z * R * sg;
      const L = Math.abs(a) * R;
      const psi0 = psi;
      const pointAt = (t) => {
        const ps = psi0 - a * (t / L);
        const l = leftOf(ps);
        return { x: cx - l.x * R * sg, z: cz - l.z * R * sg, psi: ps };
      };
      let t = carry;
      while (t < L - 1e-9) {
        const q = pointAt(t);
        samples.push({ x: q.x, z: q.z, psi: q.psi, s: s + t, seg });
        t += DS;
      }
      carry = t - L;
      const e = pointAt(L);
      x = e.x; z = e.z; psi = e.psi; s += L;
    }
    seg._sEnd = s;
  }
  const err = Math.hypot(x - def.start.x, z - def.start.z);
  if (err > 0.5) console.warn(`Strecke nicht geschlossen: Abweichung ${err.toFixed(2)} m`);
  return samples;
}

// ---------------------------------------------------------------------
function monotoneCubic(keys) {
  const n = keys.length;
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1].y - keys[i].y) / (keys[i + 1].s - keys[i].s));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else m[i] = (d[i - 1] + d[i]) / 2;
  }
  // Fritsch-Carlson: Überschwinger verhindern
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (s) => {
    if (s <= keys[0].s) return keys[0].y;
    if (s >= keys[n - 1].s) return keys[n - 1].y;
    let i = 0;
    while (i < n - 2 && s > keys[i + 1].s) i++;
    const h = keys[i + 1].s - keys[i].s;
    const t = (s - keys[i].s) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * keys[i].y + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * keys[i + 1].y + (t3 - t2) * h * m[i + 1];
  };
}

function slidingMax(arr, radius) {
  const n = arr.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = -Infinity;
    for (let k = -radius; k <= radius; k++) m = Math.max(m, arr[((i + k) % n + n) % n]);
    out[i] = m;
  }
  return out;
}

function smoothPeriodic(arr, radius) {
  const n = arr.length;
  const out = new Float64Array(n);
  if (radius < 1) { out.set(arr); return out; }
  // Dreiecksfilter (zweimal gleitender Mittelwert)
  const box = (src) => {
    const dst = new Float64Array(n);
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[((k % n) + n) % n];
    for (let i = 0; i < n; i++) {
      dst[i] = acc / (2 * radius + 1);
      acc += src[(i + radius + 1) % n] - src[((i - radius) % n + n) % n];
    }
    return dst;
  };
  return box(box(arr));
}

/** Interpolierter Rahmen bei Bogenlänge s. */
export function frameAtS(frames, length, s) {
  const N = frames.length;
  s = ((s % length) + length) % length;
  const i = Math.min(N - 1, Math.floor(s / DS));
  const f0 = frames[i], f1 = frames[(i + 1) % N];
  const t = (s - f0.s) / DS;
  const lerpV = (a, b) => a.clone().lerp(b, t);
  const pts = {};
  for (const k of Object.keys(f0.pts)) pts[k] = lerpV(f0.pts[k], f1.pts[k]);
  return {
    s, i,
    p: lerpV(f0.p, f1.p),
    T: lerpV(f0.T, f1.T).normalize(),
    L: lerpV(f0.L, f1.L).normalize(),
    L0: lerpV(f0.L0, f1.L0).normalize(),
    N: lerpV(f0.N, f1.N).normalize(),
    hw: f0.hw + (f1.hw - f0.hw) * t,
    bank: f0.bank + (f1.bank - f0.bank) * t,
    pts,
  };
}

function buildKicker(frames, length, s0, k) {
  // Keil über die gesamte Fahrbahnbreite, folgt der Straßenfläche
  const n = 10;
  const rows = [];
  for (let j = 0; j <= n; j++) {
    const s = s0 + k.length * (j / n);
    const f = frameAtS(frames, length, s);
    const t = j / n;
    const h = k.height * t * t; // gewölbtes Profil: flacher Einlauf, steilere Lippe
    const w = f.hw + 0.2;
    rows.push({
      l: f.p.clone().addScaledVector(f.L, w).addScaledVector(f.N, h),
      r: f.p.clone().addScaledVector(f.L, -w).addScaledVector(f.N, h),
      lb: f.p.clone().addScaledVector(f.L, w).addScaledVector(f.N, -0.05),
      rb: f.p.clone().addScaledVector(f.L, -w).addScaledVector(f.N, -0.05),
      f,
    });
  }
  const positions = [], indices = [], uvs = [];
  const push = (v, u, vv) => { positions.push(v.x, v.y, v.z); uvs.push(u, vv); return positions.length / 3 - 1; };
  for (let j = 0; j < n; j++) {
    const a = rows[j], b = rows[j + 1];
    const i0 = push(a.r, 0, j / n), i1 = push(a.l, 1, j / n), i2 = push(b.r, 0, (j + 1) / n), i3 = push(b.l, 1, (j + 1) / n);
    indices.push(i0, i2, i1, i1, i2, i3);
    // Seitenwände
    const s0a = push(a.lb, 0, 0), s0b = push(a.l, 0, 1), s1a = push(b.lb, 1, 0), s1b = push(b.l, 1, 1);
    indices.push(s0a, s0b, s1a, s1a, s0b, s1b);
    const r0a = push(a.rb, 0, 0), r0b = push(a.r, 0, 1), r1a = push(b.rb, 1, 0), r1b = push(b.r, 1, 1);
    indices.push(r0a, r1a, r0b, r1a, r1b, r0b);
  }
  // Rückwand
  const e = rows[n];
  const b0 = push(e.rb, 0, 0), b1 = push(e.lb, 1, 0), b2 = push(e.r, 0, 1), b3 = push(e.l, 1, 1);
  indices.push(b0, b1, b2, b1, b3, b2);
  return { s: s0, length: k.length, height: k.height, positions, indices, uvs, rows };
}

function buildGrid(frames) {
  const cell = 20;
  const map = new Map();
  for (const f of frames) {
    const key = `${Math.floor(f.p.x / cell)},${Math.floor(f.p.z / cell)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(f.i);
  }
  return { cell, map };
}

function nearestDistance(track, x, z) {
  const { cell, map } = track.grid;
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
  let best = Infinity, bestI = -1;
  for (let r = 0; r <= 6; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const list = map.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const i of list) {
          const p = track.frames[i].p;
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < best) { best = d; bestI = i; }
        }
      }
    }
    if (bestI >= 0 && r * cell > Math.sqrt(best) + cell) break;
  }
  return { dist: Math.sqrt(best), index: bestI };
}

/** Projektion einer Position auf die Strecke (Index, Bogenlänge, seitlicher Abstand). */
function projectOnTrack(track, pos, hint) {
  const frames = track.frames;
  const N = frames.length;
  let bestI = -1, best = Infinity;
  if (hint !== undefined && hint >= 0) {
    for (let k = -25; k <= 25; k++) {
      const i = (hint + k + N) % N;
      const p = frames[i].p;
      const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 + 0.3 * (p.y - pos.y) ** 2;
      if (d < best) { best = d; bestI = i; }
    }
    if (best > 40 * 40) bestI = -1;
  }
  if (bestI < 0) bestI = nearestDistance(track, pos.x, pos.z).index;
  const f = frames[bestI];
  const dx = pos.x - f.p.x, dy = pos.y - f.p.y, dz = pos.z - f.p.z;
  const along = dx * f.T.x + dy * f.T.y + dz * f.T.z;
  const lateral = dx * f.L.x + dy * f.L.y + dz * f.L.z;
  let s = f.s + along;
  s = ((s % track.length) + track.length) % track.length;
  return { index: bestI, s, lateral, height: dx * f.N.x + dy * f.N.y + dz * f.N.z };
}
