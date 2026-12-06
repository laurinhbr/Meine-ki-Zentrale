/**
 * Stilisiertes, aber proportionsgetreues 3D-Automodell.
 *
 * Die Karosserie wird aus Querschnitten "geloftet" (wie Spanten beim Bootsbau):
 * entlang der Fahrzeuglänge wird an vielen Stellen ein abgerundeter Querschnitt
 * berechnet und zu einer Fläche verbunden. Radhäuser, Kotflügel-Wölbungen,
 * Kabine, Lichter, Felgen und Innenraum entstehen aus den Maßen der
 * Fahrzeugdefinition – die Optik passt damit immer zur Physik.
 *
 * Koordinaten (wie in der Physik): +Z vorne, +Y oben, +X links, Ursprung = Schwerpunkt.
 */
import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, MeshPhysicalMaterial,
  LatheGeometry, CylinderGeometry, BoxGeometry, CircleGeometry, TorusGeometry, SphereGeometry,
  Vector2, Vector3, Color, DoubleSide, MathUtils,
} from 'three';

// --------------------------------------------------------------------------
//  Stil-Tabellen (u = 0 hinten … 1 vorne)
// --------------------------------------------------------------------------
const STYLES = {
  coupe: { // Frontmotor-Sportwagen: lange Haube, Kabine hinten
    top: [[0, 0.66], [0.03, 0.92], [0.1, 1.08], [0.25, 1.12], [0.45, 1.1], [0.62, 1.04], [0.8, 0.94], [0.93, 0.84], [0.985, 0.68], [1, 0.52]],
    width: [[0, 0.86], [0.04, 0.95], [0.2, 1.0], [0.5, 0.97], [0.75, 1.0], [0.92, 0.95], [1, 0.8]],
    cabin: { u0: 0.16, u1: 0.64, rearEnd: 0.4, wsStart: 0.66, topWidth: 0.74 },
    fender: 0.05, spoiler: 'duck', caliper: 0xd8312b,
  },
  supercar: { // Mittelmotor: flache Front, Kabine weit vorn, breite Hüften
    top: [[0, 0.76], [0.03, 0.98], [0.12, 1.1], [0.3, 1.1], [0.45, 1.02], [0.6, 0.94], [0.8, 0.84], [0.92, 0.74], [0.985, 0.56], [1, 0.44]],
    width: [[0, 0.9], [0.05, 0.98], [0.22, 1.0], [0.42, 0.93], [0.6, 0.92], [0.78, 0.97], [0.94, 0.92], [1, 0.74]],
    cabin: { u0: 0.3, u1: 0.73, rearEnd: 0.46, wsStart: 0.53, topWidth: 0.7 },
    fender: 0.025, spoiler: 'wing', caliper: 0xf5c400,
  },
  hatch: { // Kompakter Tourenwagen: hohe Kabine bis ans Heck
    top: [[0, 0.76], [0.02, 1.0], [0.06, 1.12], [0.3, 1.13], [0.6, 1.11], [0.75, 1.06], [0.88, 0.96], [0.96, 0.8], [1, 0.6]],
    width: [[0, 0.9], [0.03, 0.97], [0.15, 1.0], [0.85, 1.0], [0.95, 0.95], [1, 0.82]],
    cabin: { u0: 0.05, u1: 0.73, rearEnd: 0.1, wsStart: 0.68, topWidth: 0.8 },
    fender: 0.03, spoiler: 'roof', caliper: 0x1aa3ff,
  },
};

function curve(points, u) {
  if (u <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (u <= points[i][0]) {
      const [u0, v0] = points[i - 1], [u1, v1] = points[i];
      const t = (u - u0) / (u1 - u0);
      const s = t * t * (3 - 2 * t); // weicher Übergang
      return v0 + (v1 - v0) * (0.5 * t + 0.5 * s);
    }
  }
  return points[points.length - 1][1];
}
const smooth = (a, b, x) => { const t = MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

/**
 * Loft: verbindet Querschnitte (gleiche Punktzahl, gegen den Uhrzeigersinn
 * von vorn gesehen) zu einer Fläche mit Deckeln an beiden Enden.
 */
function loft(stations, colorFn) {
  const pos = [], col = [], idx = [];
  const M = stations[0].pts.length;
  const c = new Color();
  for (const st of stations) {
    for (const [x, y] of st.pts) {
      pos.push(x, y, st.z);
      colorFn(x, y, st, c);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * M + j, b = i * M + ((j + 1) % M), cc = (i + 1) * M + j, d = (i + 1) * M + ((j + 1) % M);
      idx.push(a, b, cc, b, d, cc);
    }
  }
  // Deckel
  const cap = (st, si, front) => {
    let cx = 0, cy = 0;
    for (const [x, y] of st.pts) { cx += x; cy += y; }
    cx /= M; cy /= M;
    const ci = pos.length / 3;
    pos.push(cx, cy, st.z);
    colorFn(cx, cy, st, c);
    col.push(c.r, c.g, c.b);
    for (let j = 0; j < M; j++) {
      const a = si * M + j, b = si * M + ((j + 1) % M);
      if (front) idx.push(ci, a, b); else idx.push(ci, b, a);
    }
  };
  cap(stations[0], 0, false);
  cap(stations[stations.length - 1], stations.length - 1, true);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// --------------------------------------------------------------------------
export function createCarModel(def, { ghost = false, interior = true } = {}) {
  const G = def.geometry, B = def.body, V = def.visual;
  const style = STYLES[V.style] || STYLES.coupe;
  const gy = G.groundY;
  const zF = G.zFront, zR = G.zRear, len = zF - zR;
  const W = B.width / 2;
  const belt = B.beltHeight;
  const roofY = gy + B.height;
  const uOf = (z) => (z - zR) / len;

  // Radhäuser (statische Radposition)
  const axles = [
    { z: G.frontAxleZ, r: def.wheels[0].radius },
    { z: G.rearAxleZ, r: def.wheels[2].radius },
  ];
  const archR = (ax) => ax.r + 0.05;

  const hoodTop = (z) => gy + belt * curve(style.top, uOf(z));
  const fenderTop = (z) => {
    let y = hoodTop(z);
    for (const ax of axles) {
      const R = archR(ax);
      const dz = Math.abs(z - ax.z);
      const archTop = gy + ax.r + R + style.fender;
      const k = 1 - smooth(R * 0.75, R + 0.45, dz);
      y = Math.max(y, y + (archTop - y) * k);
    }
    return y;
  };
  const halfWidth = (z) => W * curve(style.width, uOf(z));
  const bottomAt = (z) => {
    const u = uOf(z);
    let y = gy + B.groundClearance + 0.07 * smooth(0.95, 1, u) + 0.09 * (1 - smooth(0, 0.045, u));
    for (const ax of axles) {
      const R = archR(ax);
      const dz = z - ax.z;
      if (Math.abs(dz) < R) y = Math.max(y, gy + ax.r + Math.sqrt(R * R - dz * dz));
    }
    return y;
  };

  // ---- Farben ----
  const colorBody = (x, y, st, out) => out.setRGB(1, 1, 1);

  // ---- Karosserie-Querschnitt ----
  const M = 56;
  const bodySection = (z, scale = 1) => {
    const w = halfWidth(z) * scale;
    const top = fenderTop(z), hood = hoodTop(z);
    const bot = bottomAt(z);
    const cy0 = (top + bot) / 2, hh0 = (top - bot) / 2;
    const cy = cy0, hh = hh0 * scale;
    const valley = Math.max(0, top - hood);
    const pts = [];
    for (let j = 0; j < M; j++) {
      const th = (j / M) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      const upper = s > 0;
      const nx = upper ? 2 / 2.4 : 2 / 7;
      let x = w * spow(c, nx);
      let y = cy + hh * spow(s, upper ? 2 / 2.6 : 2 / 7);
      // Schulterlinie leicht nach außen gewölbt, unten eingezogen
      const yy = (y - cy) / Math.max(hh, 1e-3);
      x *= 1 - 0.05 * Math.max(0, -yy) - 0.04 * Math.max(0, yy - 0.4);
      // Haube zwischen den Kotflügeln absenken
      if (upper && valley > 0.005) {
        const q = Math.min(1, Math.abs(x) / (w * 0.66));
        y -= valley * Math.pow(1 - q * q, 1.5) * scale;
      }
      pts.push([x, y]);
    }
    return { z, pts, top };
  };
  const stations = [];
  const addSt = (z, scale) => stations.push(bodySection(z, scale));
  // abgerundetes Heck
  addSt(zR, 0.62); addSt(zR + 0.02, 0.86); addSt(zR + 0.06, 0.96);
  const zs = new Set();
  for (let z = zR + 0.12; z < zF - 0.12; z += 0.09) zs.add(+z.toFixed(4));
  for (const ax of axles) {
    const R = archR(ax);
    for (let k = -14; k <= 14; k++) zs.add(+(ax.z + (k / 14) * (R + 0.02)).toFixed(4));
  }
  [...zs].sort((a, b) => a - b).filter((z) => z > zR + 0.08 && z < zF - 0.08).forEach((z) => addSt(z, 1));
  addSt(zF - 0.06, 0.96); addSt(zF - 0.02, 0.86); addSt(zF, 0.6);

  const group = new Group();
  group.name = 'car-' + def.id;
  const mats = makeMaterials(V, style, ghost);
  if (mats.paint.userData.uniforms) mats.paint.userData.uniforms.uSill.value = gy + B.groundClearance + 0.1;
  const bodyMesh = new Mesh(loft(stations, colorBody), mats.paint);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // ---- Radhaus-Schalen (dunkel, damit man nicht durch die Karosserie sieht) ----
  for (const ax of axles) {
    const R = archR(ax);
    const g = new CylinderGeometry(R, R, W * 2 * 0.9, 20, 1, true, -Math.PI / 2, Math.PI);
    g.rotateZ(Math.PI / 2);
    const m = new Mesh(g, mats.liner);
    m.position.set(0, gy + ax.r, ax.z);
    group.add(m);
  }

  // ---- Kabine (Glas) ----
  const cab = style.cabin;
  const zc0 = zR + cab.u0 * len, zc1 = zR + cab.u1 * len;
  const cabHeightAt = (t) => {
    if (t < cab.rearEnd) return smooth(0, cab.rearEnd, t) ** 0.6;
    if (t > cab.wsStart) return 1 - smooth(cab.wsStart, 1, t) ** 1.1;
    return 1;
  };
  const MC = 28;
  const cabinSection = (z) => {
    const t = (z - zc0) / (zc1 - zc0);
    const base = hoodTop(z) - 0.03;
    const hf = cabHeightAt(t);
    const yt = base + (roofY - base) * hf;
    const wb = halfWidth(z) * 0.93;
    const wt = wb * (cab.topWidth + (1 - cab.topWidth) * (1 - hf) * 0.5);
    // Rundum-Polygon als Superellipse-Trapez
    const out = [];
    for (let j = 0; j < MC; j++) {
      const th = (j / MC) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      if (s >= 0) {
        const w = wb + (wt - wb) * Math.pow(s, 0.9);
        out.push([w * spow(c, 0.35), base + (yt - base) * spow(s, 0.3)]);
      } else {
        out.push([wb * spow(c, 0.2), base - 0.02 + 0.02 * spow(s, 0.2)]);
      }
    }
    return { z, pts: out, top: yt };
  };
  const cabSt = [];
  for (let i = 0; i <= 36; i++) {
    const z = zc0 + (zc1 - zc0) * (i / 36);
    cabSt.push(cabinSection(z));
  }
  const glass = new Mesh(loft(cabSt, (x, y, st, out) => out.setRGB(1, 1, 1)), mats.glass);
  glass.castShadow = true;
  group.add(glass);

  // Dach in Wagenfarbe (über dem flachen Kabinenteil)
  const tRoof0 = cab.rearEnd + 0.04, tRoof1 = cab.wsStart - 0.03;
  if (tRoof1 > tRoof0) {
    const roofSt = [];
    for (let i = 0; i <= 14; i++) {
      const t = tRoof0 + (tRoof1 - tRoof0) * (i / 14);
      const z = zc0 + (zc1 - zc0) * t;
      const base = hoodTop(z) - 0.03;
      const hf = cabHeightAt(t);
      const yt = base + (roofY - base) * hf;
      const wb = halfWidth(z) * 0.93;
      const wt = wb * (cab.topWidth + (1 - cab.topWidth) * (1 - hf) * 0.5) + 0.012;
      const pts = [];
      const MR = 20;
      for (let j = 0; j < MR; j++) {
        const th = (j / MR) * Math.PI * 2;
        const c = Math.cos(th), s = Math.sin(th);
        pts.push([wt * spow(c, 0.3), yt - 0.045 + (s > 0 ? 0.057 * spow(s, 0.4) : 0.02 * s)]);
      }
      roofSt.push({ z, pts, top: yt + 0.01 });
    }
    const roof = new Mesh(loft(roofSt, colorBody), mats.paint);
    roof.castShadow = true;
    group.add(roof);
  }

  // ---- Anbauteile ----
  const addBox = (sx, sy, sz, x, y, z, mat, rx = 0) => {
    const m = new Mesh(new BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    group.add(m);
    return m;
  };
  // Scheinwerfer
  const zHead = zF - 0.16;
  const yHead = hoodTop(zHead) - 0.06;
  const wHead = halfWidth(zHead);
  const headGeo = new SphereGeometry(1, 16, 8);
  for (const sx of [1, -1]) {
    const m = new Mesh(headGeo, mats.headlight);
    m.scale.set(0.15, 0.035, 0.1);
    m.position.set(sx * wHead * 0.64, yHead, zHead);
    m.rotation.x = -0.25;
    group.add(m);
  }
  // Rückleuchten, Rückfahrlicht
  const zTail = zR + 0.035;
  const yTail = hoodTop(zR + 0.1) - 0.08;
  const wTail = halfWidth(zR + 0.1);
  const tailLights = [];
  for (const sx of [1, -1]) {
    tailLights.push(addBox(0.34, 0.065, 0.05, sx * wTail * 0.6, yTail, zTail, mats.tail));
    addBox(0.09, 0.05, 0.04, sx * wTail * 0.3, yTail - 0.005, zTail + 0.004, mats.reverse);
  }
  // Kühlergrill / Lufteinlass, Diffusor, Kennzeichen
  addBox(W * 0.95, 0.12, 0.06, 0, gy + B.groundClearance + 0.15, zF - 0.06, mats.trim);
  addBox(W * 1.2, 0.1, 0.12, 0, gy + B.groundClearance + 0.07, zR + 0.06, mats.trim);
  addBox(0.42, 0.11, 0.02, 0, yTail - 0.16, zR + 0.005, mats.plate);
  // Auspuff
  const exGeo = new CylinderGeometry(0.045, 0.045, 0.16, 12);
  exGeo.rotateX(Math.PI / 2);
  for (const sx of (V.style === 'supercar' ? [0.12, -0.12] : [0.45, -0.45])) {
    const m = new Mesh(exGeo, mats.chrome);
    m.position.set(sx * W, gy + B.groundClearance + 0.12, zR + 0.03);
    group.add(m);
  }
  // Außenspiegel
  const zMir = zc0 + (zc1 - zc0) * Math.min(0.97, cab.wsStart + 0.12);
  const yMir = hoodTop(zMir) + 0.09;
  for (const sx of [1, -1]) {
    addBox(0.14, 0.07, 0.09, sx * (halfWidth(zMir) * 0.9 + 0.07), yMir, zMir, mats.paintSolid);
  }
  // Spoiler
  if (style.spoiler === 'wing') {
    const zw = zR + 0.22, yw = hoodTop(zw) + 0.2;
    addBox(W * 1.75, 0.035, 0.32, 0, yw, zw, mats.trim, -0.08);
    for (const sx of [0.55, -0.55]) addBox(0.04, 0.26, 0.12, sx * W, yw - 0.14, zw + 0.02, mats.trim);
    for (const sx of [1, -1]) addBox(0.03, 0.14, 0.38, sx * W * 0.88, yw + 0.02, zw, mats.trim);
  } else if (style.spoiler === 'roof') {
    const zw = zc0 + 0.06, yw = roofY - 0.01;
    addBox(halfWidth(zw) * 1.5, 0.04, 0.3, 0, yw, zw - 0.05, mats.trim, 0.18);
  } else if (style.spoiler === 'duck') {
    const zw = zR + 0.1, yw = hoodTop(zw) + 0.03;
    addBox(halfWidth(zw) * 1.5, 0.025, 0.12, 0, yw, zw, mats.paintSolid, 0.2);
  }

  // ---- Räder ----
  const wheels = [];
  for (const wd of def.wheels) {
    const root = new Group();
    root.position.set(wd.x, gy + wd.radius, wd.z);
    const steer = new Group();
    const spin = new Group();
    const wheelMesh = makeWheel(wd.radius, wd.width, mats);
    if (wd.side < 0) wheelMesh.rotation.y = Math.PI; // Felgenseite nach außen
    // Rad liegt etwas außerhalb der Federbein-Aufnahme
    spin.add(wheelMesh);
    steer.add(spin);
    // Bremssattel (dreht nicht mit)
    const cal = new Mesh(new BoxGeometry(0.07, 0.16, 0.11), mats.caliper);
    cal.position.set(wd.side * wd.width * 0.12, wd.radius * 0.38, -wd.radius * 0.28 * (wd.axle === 0 ? 1 : -1));
    steer.add(cal);
    root.add(steer);
    group.add(root);
    wheels.push({ root, steer, spin, def: wd });
  }

  // ---- Innenraum (für die Cockpit-Ansicht) ----
  const cabinZ = (t) => zc0 + (zc1 - zc0) * t;
  const zWsTop = cabinZ(cab.wsStart);
  const zWsBase = cabinZ(0.985);
  const driverX = 0.37 * (W / 0.9);
  const eye = new Vector3(driverX, roofY - 0.16, zWsTop - 0.42);
  const interiorGroup = new Group();
  interiorGroup.visible = false;
  if (interior) {
    const im = mats.interior;
    const ib = (sx, sy, sz, x, y, z, mat = im, rx = 0, ry = 0, rz = 0) => {
      const m = new Mesh(new BoxGeometry(sx, sy, sz), mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      interiorGroup.add(m);
      return m;
    };
    const baseY = hoodTop(zWsBase);
    // Armaturenbrett
    ib(W * 1.8, 0.16, 0.5, 0, baseY - 0.06, zWsBase - 0.25);
    ib(0.34, 0.1, 0.16, driverX, baseY + 0.02, zWsBase - 0.48, mats.trim, -0.4);
    // Türverkleidungen, Boden, Dachhimmel
    const zMid = (zWsBase + eye.z - 0.6) / 2, zLen = zWsBase - eye.z + 0.9;
    for (const sx of [1, -1]) ib(0.04, baseY - (gy + 0.25) + 0.05, zLen, sx * W * 0.86, (baseY + gy + 0.25) / 2, zMid);
    ib(W * 1.7, 0.03, zLen, 0, gy + 0.25, zMid);
    const liner = new Mesh(new BoxGeometry(W * 1.5, 0.02, zWsTop - (eye.z - 0.7)), im);
    liner.position.set(0, roofY - 0.03, (zWsTop + eye.z - 0.7) / 2);
    interiorGroup.add(liner);
    // A-Säulen
    const pillarLen = Math.hypot(zWsBase - zWsTop, roofY - baseY);
    const pillarAng = Math.atan2(zWsBase - zWsTop, roofY - baseY);
    for (const sx of [1, -1]) {
      const xw = (halfWidth(zWsTop) * 0.93 * cab.topWidth + halfWidth(zWsBase) * 0.93) / 2;
      ib(0.07, pillarLen, 0.07, sx * xw * 0.97, (roofY + baseY) / 2, (zWsTop + zWsBase) / 2, im, pillarAng);
    }
    // Lenkrad
    const wheelGroup = new Group();
    wheelGroup.position.set(driverX, eye.y - 0.36, eye.z + 0.46);
    wheelGroup.rotation.x = -0.35;
    const rim = new Mesh(new TorusGeometry(0.175, 0.02, 8, 32), mats.trim);
    wheelGroup.add(rim);
    const spokeGeo = new BoxGeometry(0.3, 0.035, 0.02);
    const sp1 = new Mesh(spokeGeo, mats.trim); wheelGroup.add(sp1);
    const sp2 = new Mesh(new BoxGeometry(0.035, 0.16, 0.02), mats.trim); sp2.position.y = -0.08; wheelGroup.add(sp2);
    const mark = new Mesh(new BoxGeometry(0.03, 0.03, 0.025), mats.stripeMark); mark.position.y = 0.175; wheelGroup.add(mark);
    const column = new Group();
    column.add(wheelGroup);
    interiorGroup.add(column);
    interiorGroup.userData.steeringWheel = wheelGroup;
    // Sitze
    for (const sx of [driverX, -driverX]) {
      ib(0.5, 0.12, 0.5, sx, gy + 0.36, eye.z - 0.05);
      ib(0.5, 0.65, 0.12, sx, gy + 0.68, eye.z - 0.32, im, -0.18);
    }
    // Innenspiegel
    ib(0.2, 0.05, 0.02, 0, roofY - 0.1, zWsTop - 0.05, mats.trim);
    group.add(interiorGroup);
  }

  // Motorhauben-Kamera
  const zHood = zWsBase + 0.25;
  const hoodCam = new Vector3(0, hoodTop(zHood) + 0.2, zHood);

  return new CarView(group, wheels, { tailLights, mats, eye, hoodCam, interiorGroup, def });
}

/**
 * Autolack mit Klarlack. Schweller (unten) in Akzentfarbe und Rennstreifen
 * oben werden pixelgenau im Shader aus der Fahrzeug-Position berechnet.
 */
function paintMaterial(V) {
  const m = new MeshPhysicalMaterial({ color: V.color, metalness: 0.35, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06 });
  m.userData.uniforms = {
    uAccent: { value: new Color(V.accent) },
    uStripe: { value: new Color(V.stripe ?? V.color) },
    uSill: { value: 0 },
    uStripeBand: { value: new Vector2(0.07, 0.2) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjN;\nuniform vec3 uAccent;\nuniform vec3 uStripe;\nuniform float uSill;\nuniform vec2 uStripeBand;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ax = abs(vObjPos.x);
        float stripe = step(uStripeBand.x, ax) * step(ax, uStripeBand.y) * smoothstep(0.55, 0.75, normalize(vObjN).y);
        diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, stripe);
        diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, step(vObjPos.y, uSill));`);
  };
  m.customProgramCacheKey = () => 'paint-stripes';
  return m;
}

function makeMaterials(V, style, ghost) {
  if (ghost) {
    const g = new MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.28, depthWrite: false, emissive: 0x2a6f9a, emissiveIntensity: 0.6, vertexColors: false });
    const all = { paint: g, paintSolid: g, glass: g, trim: g, liner: g, tire: g, rim: g, rimFace: g, disc: g, caliper: g, headlight: g, tail: g, reverse: g, chrome: g, plate: g, interior: g, stripeMark: g };
    return all;
  }
  return {
    paint: paintMaterial(V),
    paintSolid: new MeshPhysicalMaterial({ color: V.color, metalness: 0.35, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06 }),
    glass: new MeshPhysicalMaterial({ color: 0x0a1016, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }),
    trim: new MeshStandardMaterial({ color: V.accent, roughness: 0.55, metalness: 0.2 }),
    liner: new MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, side: DoubleSide }),
    tire: new MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.93 }),
    rim: new MeshStandardMaterial({ color: V.rim, metalness: 0.85, roughness: 0.28 }),
    rimFace: new MeshStandardMaterial({ color: 0x24262a, metalness: 0.5, roughness: 0.5 }),
    disc: new MeshStandardMaterial({ color: 0x8a8d92, metalness: 0.8, roughness: 0.42 }),
    caliper: new MeshStandardMaterial({ color: style.caliper, roughness: 0.4, metalness: 0.2 }),
    headlight: new MeshStandardMaterial({ color: 0xf4f6ff, emissive: 0xfff5dc, emissiveIntensity: 1.2, roughness: 0.1 }),
    tail: new MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff1a10, emissiveIntensity: 0.35, roughness: 0.25 }),
    reverse: new MeshStandardMaterial({ color: 0xbfc4cc, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.2 }),
    chrome: new MeshStandardMaterial({ color: 0xcfd2d6, metalness: 1, roughness: 0.18 }),
    plate: new MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.6 }),
    interior: new MeshStandardMaterial({ color: 0x17181b, roughness: 0.85, side: DoubleSide }),
    stripeMark: new MeshStandardMaterial({ color: V.stripe ?? 0xffffff, roughness: 0.5 }),
  };
}

/** Rad: Reifen (Drehkörper), Felge mit Speichen, Bremsscheibe. Achse = X. */
function makeWheel(r, w, mats) {
  const g = new Group();
  const rimR = r * 0.68;
  // Reifenprofil (in der x-y-Ebene der Lathe: x = Radius, y = Breite)
  const hw = w / 2;
  const prof = [
    new Vector2(rimR * 0.98, -hw * 0.86), new Vector2(r * 0.86, -hw), new Vector2(r * 0.97, -hw * 0.9),
    new Vector2(r, -hw * 0.62), new Vector2(r, hw * 0.62), new Vector2(r * 0.97, hw * 0.9),
    new Vector2(r * 0.86, hw), new Vector2(rimR * 0.98, hw * 0.86),
  ];
  const tireGeo = new LatheGeometry(prof, 36);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new Mesh(tireGeo, mats.tire);
  tire.castShadow = true;
  g.add(tire);
  // Felgenbett
  const barrel = new CylinderGeometry(rimR, rimR, w * 0.82, 28, 1, true);
  barrel.rotateZ(Math.PI / 2);
  g.add(new Mesh(barrel, mats.rimFace));
  // Felgenstern (außen = +X)
  const face = new CircleGeometry(rimR * 0.98, 28);
  face.rotateY(Math.PI / 2);
  const faceMesh = new Mesh(face, mats.rimFace);
  faceMesh.position.x = hw * 0.55;
  g.add(faceMesh);
  const lip = new TorusGeometry(rimR * 0.97, 0.018, 6, 32);
  lip.rotateY(Math.PI / 2);
  const lipMesh = new Mesh(lip, mats.rim);
  lipMesh.position.x = hw * 0.7;
  g.add(lipMesh);
  const spokes = 5;
  for (let i = 0; i < spokes; i++) {
    const sp = new Mesh(new BoxGeometry(0.03, rimR * 0.95, 0.055), mats.rim);
    const a = (i / spokes) * Math.PI * 2;
    sp.position.set(hw * 0.62, Math.cos(a) * rimR * 0.48, Math.sin(a) * rimR * 0.48);
    sp.rotation.x = -a;
    g.add(sp);
  }
  const hub = new CylinderGeometry(rimR * 0.2, rimR * 0.22, 0.05, 16);
  hub.rotateZ(Math.PI / 2);
  const hubMesh = new Mesh(hub, mats.rim);
  hubMesh.position.x = hw * 0.62;
  g.add(hubMesh);
  // Bremsscheibe (hinter dem Felgenstern)
  const disc = new CylinderGeometry(rimR * 0.82, rimR * 0.82, 0.03, 28);
  disc.rotateZ(Math.PI / 2);
  const discMesh = new Mesh(disc, mats.disc);
  discMesh.position.x = hw * 0.1;
  g.add(discMesh);
  return g;
}

/** Laufzeit-Teil: überträgt den (interpolierten) Fahrzeugzustand auf das Modell. */
export class CarView {
  constructor(group, wheels, extra) {
    this.group = group;
    this.wheels = wheels;
    Object.assign(this, extra);
    this.brakeLevel = 0;
    this._v = new Vector3();
  }

  /**
   * prev/curr: Zustands-Schnappschüsse der Physik, alpha: Interpolationsfaktor.
   */
  updateFromSnapshots(prev, curr, alpha) {
    this.group.position.lerpVectors(prev.pos, curr.pos, alpha);
    this.group.quaternion.slerpQuaternions(prev.quat, curr.quat, alpha);
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i], a = prev.wheels[i], b = curr.wheels[i];
      const susp = a.suspLength + (b.suspLength - a.suspLength) * alpha;
      w.root.position.y = w.def.y - susp;
      let da = b.angle - a.angle;
      if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
      w.spin.rotation.x = a.angle + da * alpha;
      w.steer.rotation.y = a.steer + (b.steer - a.steer) * alpha;
    }
  }

  /** Lichter: Bremse (0..1), Rückwärtsgang. */
  setLights(brake, reverse, headlights = true) {
    this.brakeLevel += (brake - this.brakeLevel) * 0.5;
    if (this.mats.tail.emissiveIntensity !== undefined) {
      this.mats.tail.emissiveIntensity = 0.35 + this.brakeLevel * 3.2;
      this.mats.reverse.emissiveIntensity = reverse ? 2.2 : 0;
      this.mats.headlight.emissiveIntensity = headlights ? 1.2 : 0.2;
    }
  }

  setSteeringWheel(angle) {
    const sw = this.interiorGroup.userData.steeringWheel;
    if (sw) sw.rotation.z = angle;
  }

  setCockpit(on) {
    this.interiorGroup.visible = on;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    for (const m of Object.values(this.mats)) m.dispose && m.dispose();
  }
}
