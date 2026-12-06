/**
 * Darstellung der Strecke: Beläge, Randsteine, Rampen, Barrieren,
 * Start-/Zielbogen, Checkpoints, Bäume, Tribüne und Landschaft.
 */
import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Group, InstancedMesh, Object3D,
  BoxGeometry, CylinderGeometry, ConeGeometry, PlaneGeometry, DodecahedronGeometry, Color, Vector3,
  Matrix4, Quaternion, DoubleSide, MeshBasicMaterial,
} from 'three';
import * as TX from './textures.js';

function geometryFrom(buf, worldUV = 0) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(buf.positions, 3));
  if (worldUV) {
    const uv = [];
    for (let i = 0; i < buf.positions.length; i += 3) uv.push(buf.positions[i] / worldUV, buf.positions[i + 2] / worldUV);
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  } else {
    g.setAttribute('uv', new Float32BufferAttribute(buf.uvs, 2));
  }
  g.setIndex(buf.indices);
  g.computeVertexNormals();
  return g;
}

/** Pseudozufall mit festem Startwert (gleiche Bäume bei jedem Start). */
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function createMaterials(renderer) {
  return {
    asphalt: new MeshStandardMaterial({ map: TX.asphaltTexture(renderer), roughness: 0.92, metalness: 0 }),
    pad: new MeshStandardMaterial({ map: TX.padTexture(renderer), roughness: 0.9 }),
    kerb: new MeshStandardMaterial({ map: TX.kerbTexture(renderer), roughness: 0.7 }),
    gravel: new MeshStandardMaterial({ map: TX.gravelTexture(renderer), roughness: 1 }),
    grass: new MeshStandardMaterial({ map: TX.grassTexture(renderer), roughness: 1 }),
    wall: new MeshStandardMaterial({ map: TX.wallTexture(renderer), roughness: 0.85 }),
    tire: new MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.9 }),
    tireBand: new MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.8 }),
    ramp: new MeshStandardMaterial({ map: TX.asphaltTexture(renderer, { lines: false }), roughness: 0.85, color: 0xc8c8c8 }),
    rampSide: new MeshStandardMaterial({ color: 0xf2b134, roughness: 0.7 }),
    trunk: new MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 }),
    leaves: new MeshStandardMaterial({ color: 0x3e6e35, roughness: 1, flatShading: true }),
    leaves2: new MeshStandardMaterial({ color: 0x55823a, roughness: 1, flatShading: true }),
    hill: new MeshStandardMaterial({ color: 0x6d8a5b, roughness: 1, flatShading: true }),
    steel: new MeshStandardMaterial({ color: 0xdcdfe4, roughness: 0.4, metalness: 0.6 }),
    dark: new MeshStandardMaterial({ color: 0x23262c, roughness: 0.7 }),
    seat: new MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.7 }),
    checker: new MeshStandardMaterial({ map: TX.checkerTexture(renderer, 12), roughness: 0.8 }),
    cone: new MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 }),
    coneBand: new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 }),
  };
}

export function createTrackView(track, renderer, mats = createMaterials(renderer)) {
  const root = new Group();
  root.name = 'track';
  const add = (geo, mat, { cast = false, receive = true } = {}) => {
    const m = new Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    root.add(m);
    return m;
  };

  // ---- Beläge ----
  const S = track.surfaces;
  if (S.asphalt) add(geometryFrom(S.asphalt), mats.asphalt);
  if (S.kerb) add(geometryFrom(S.kerb), mats.kerb);
  if (S.gravel) add(geometryFrom(S.gravel, 5), mats.gravel);
  if (S.grass) add(geometryFrom(S.grass, 8), mats.grass);
  if (S.embankment) add(geometryFrom(S.embankment, 8), mats.grass);

  // ---- Rampen ----
  for (const k of track.kickers) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(k.positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(k.uvs, 2));
    g.setIndex(k.indices);
    g.computeVertexNormals();
    add(g, mats.rampSide, { cast: true });
    // Fahrfläche mit Pfeilen
    const top = new BufferGeometry();
    const pos = [], uv = [], idx = [];
    k.rows.forEach((r, j) => {
      pos.push(r.r.x, r.r.y + 0.01, r.r.z, r.l.x, r.l.y + 0.01, r.l.z);
      uv.push(0, j / (k.rows.length - 1) * k.length / 6, 1, j / (k.rows.length - 1) * k.length / 6);
    });
    for (let j = 0; j < k.rows.length - 1; j++) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    top.setAttribute('position', new Float32BufferAttribute(pos, 3));
    top.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    top.setIndex(idx);
    top.computeVertexNormals();
    add(top, rampTopMaterial(renderer));
  }

  // ---- Barrieren ----
  const walls = track.barriers.filter((b) => b.type === 'wall');
  const tires = track.barriers.filter((b) => b.type !== 'wall');
  if (walls.length) {
    const im = new InstancedMesh(new BoxGeometry(1, 1, 1), mats.wall, walls.length);
    const o = new Object3D();
    walls.forEach((b, i) => {
      o.position.set(b.pos.x, b.pos.y + b.height / 2 - 0.1, b.pos.z);
      o.rotation.set(0, b.yaw, 0);
      o.scale.set(b.thickness, b.height, b.length);
      o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
    });
    im.castShadow = true; im.receiveShadow = true;
    root.add(im);
  }
  if (tires.length) {
    // Je Barrieren-Block zwei Reihen Reifenstapel
    const perBlock = 4;
    const geo = new CylinderGeometry(0.33, 0.33, 0.9, 14);
    const im = new InstancedMesh(geo, mats.tire, tires.length * perBlock);
    const band = new InstancedMesh(new CylinderGeometry(0.335, 0.335, 0.16, 14), mats.tireBand, tires.length * perBlock);
    const o = new Object3D();
    let n = 0;
    for (const b of tires) {
      const dir = new Vector3(Math.sin(b.yaw), 0, Math.cos(b.yaw));
      const side = new Vector3(dir.z, 0, -dir.x);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
        o.position.set(b.pos.x, b.pos.y + 0.45 - 0.05, b.pos.z)
          .addScaledVector(dir, (c - 0.5) * 0.7).addScaledVector(side, (r - 0.5) * 0.66);
        o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix();
        im.setMatrixAt(n, o.matrix);
        o.position.y += 0.18; o.updateMatrix();
        band.setMatrixAt(n, o.matrix);
        n++;
      }
    }
    im.castShadow = true; im.receiveShadow = true;
    root.add(im, band);
  }

  // ---- Start/Ziel ----
  const st = track.start;
  addGate(root, st, mats, renderer, 'VELOCITY RUSH', { width: st.hw * 2 + 3, height: 6.5, checker: true });
  // Ziellinie auf der Fahrbahn
  {
    const g = new PlaneGeometry(st.hw * 2, 1.6);
    const m = new Mesh(g, mats.checker);
    placeOnFrame(m, st, 0.02);
    m.rotateX(-Math.PI / 2);
    m.receiveShadow = true;
    root.add(m);
  }
  // Checkpoints: Bögen in Akzentfarbe
  track.checkpoints.forEach((cp, i) => {
    addGate(root, cp, mats, renderer, `CHECKPOINT ${i + 1}`, { width: cp.hw * 2 + 3, height: 5.5, accent: '#2fb0ff', thin: true });
  });

  // ---- Tribüne an der Start-Ziel-Geraden ----
  addGrandstand(root, track, mats);

  // ---- Bäume ----
  const rand = rng(42);
  const trees = [];
  let tries = 0;
  const bbox = boundsOf(track);
  while (trees.length < 520 && tries < 20000) {
    tries++;
    const x = bbox.minX - 220 + rand() * (bbox.maxX - bbox.minX + 440);
    const z = bbox.minZ - 220 + rand() * (bbox.maxZ - bbox.minZ + 440);
    const d = track.distanceToCenterline(x, z);
    if (d < 34) continue;
    // Bäume in Gruppen (Wäldchen): dichter in manchen Bereichen
    const cluster = Math.sin(x * 0.013) * Math.cos(z * 0.017) + Math.sin((x + z) * 0.006);
    if (cluster < 0.1 && rand() > 0.25) continue;
    trees.push({ x, z, s: 0.75 + rand() * 0.7, k: rand() });
  }
  addTrees(root, trees, mats);

  // ---- Hügel am Horizont ----
  addHills(root, bbox, mats);

  return { root, materials: mats };
}

function rampTopMaterial(renderer) {
  const c = TX.markingCanvas(256, (ctx, n) => {
    ctx.fillStyle = '#3b3e44';
    ctx.fillRect(0, 0, n, n);
    ctx.fillStyle = '#f2b134';
    for (const x of [0.3, 0.7]) {
      ctx.beginPath();
      ctx.moveTo(n * x, n * 0.15);
      ctx.lineTo(n * (x + 0.12), n * 0.45);
      ctx.lineTo(n * (x + 0.05), n * 0.45);
      ctx.lineTo(n * (x + 0.05), n * 0.8);
      ctx.lineTo(n * (x - 0.05), n * 0.8);
      ctx.lineTo(n * (x - 0.05), n * 0.45);
      ctx.lineTo(n * (x - 0.12), n * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  });
  const t = TX.textureFromCanvas(c, renderer);
  t.flipY = false;
  return new MeshStandardMaterial({ map: t, roughness: 0.8 });
}

function placeOnFrame(obj, f, lift = 0) {
  const m = new Matrix4().makeBasis(f.L, f.N, f.T);
  obj.quaternion.setFromRotationMatrix(m);
  obj.position.copy(f.p).addScaledVector(f.N, lift);
}

function addGate(root, f, mats, renderer, text, { width, height, checker = false, accent = '#ff5a2a', thin = false }) {
  const g = new Group();
  const yaw = Math.atan2(f.T.x, f.T.z);
  g.position.copy(f.p);
  g.rotation.y = yaw;
  const pillarW = thin ? 0.5 : 0.9;
  for (const sx of [-1, 1]) {
    const p = new Mesh(new BoxGeometry(pillarW, height, pillarW), mats.dark);
    p.position.set(sx * width / 2, height / 2 - 0.2, 0);
    p.castShadow = true;
    g.add(p);
  }
  const beamH = thin ? 0.9 : 1.5;
  const tex = TX.bannerTexture(renderer, text, { accent });
  const bannerMat = new MeshStandardMaterial({ map: tex, roughness: 0.6 });
  const beam = new Mesh(new BoxGeometry(width + pillarW, beamH, 0.4), [mats.dark, mats.dark, mats.dark, mats.dark, bannerMat, bannerMat]);
  beam.position.y = height - beamH / 2;
  beam.castShadow = true;
  g.add(beam);
  if (checker) {
    const ch = new Mesh(new BoxGeometry(width + pillarW, 0.35, 0.42), mats.checker);
    ch.position.y = height - beamH - 0.17;
    g.add(ch);
  }
  // Rückseite des Banners zeigt ebenfalls Text (Box-Material Index 5 = -Z)
  root.add(g);
  return g;
}

function addGrandstand(root, track, mats) {
  const f = track.frameAt(track.def.startS - 40);
  const g = new Group();
  const side = -1; // rechts der Fahrtrichtung
  const yaw = Math.atan2(f.T.x, f.T.z);
  g.position.copy(f.p).addScaledVector(f.L0, side * (f.hw + 16));
  g.rotation.y = yaw;
  const length = 70, rows = 8;
  for (let r = 0; r < rows; r++) {
    const step = new Mesh(new BoxGeometry(2.0, 0.5 + r * 0.55, length), r % 2 ? mats.steel : mats.dark);
    step.position.set(-side * -0 + side * (r * 1.4), (0.5 + r * 0.55) / 2, 0);
    step.castShadow = true; step.receiveShadow = true;
    g.add(step);
    const seats = new Mesh(new BoxGeometry(0.6, 0.35, length - 1), mats.seat);
    seats.position.set(side * (r * 1.4) - side * 0.5, 0.5 + r * 0.55 + 0.17, 0);
    g.add(seats);
  }
  const roof = new Mesh(new BoxGeometry(rows * 1.4 + 3, 0.3, length + 2), mats.steel);
  roof.position.set(side * (rows * 1.4) / 2, 0.5 + rows * 0.55 + 3.2, 0);
  roof.rotation.z = side * 0.06;
  roof.castShadow = true;
  g.add(roof);
  for (const z of [-length / 2, 0, length / 2]) {
    const col = new Mesh(new BoxGeometry(0.35, 0.5 + rows * 0.55 + 3.2, 0.35), mats.steel);
    col.position.set(side * (rows * 1.4 + 0.5), (0.5 + rows * 0.55 + 3.2) / 2, z);
    g.add(col);
  }
  root.add(g);
}

export function addTrees(root, trees, mats) {
  const trunkGeo = new CylinderGeometry(0.18, 0.26, 2.2, 6);
  trunkGeo.translate(0, 1.1, 0);
  const pineGeo = new ConeGeometry(2.0, 6.5, 7);
  pineGeo.translate(0, 5.0, 0);
  const roundGeo = new DodecahedronGeometry(2.4, 0);
  roundGeo.translate(0, 4.2, 0);
  const pines = trees.filter((t) => t.k < 0.55), rounds = trees.filter((t) => t.k >= 0.55);
  const trunks = new InstancedMesh(trunkGeo, mats.trunk, trees.length);
  const pineM = new InstancedMesh(pineGeo, mats.leaves, pines.length);
  const roundM = new InstancedMesh(roundGeo, mats.leaves2, rounds.length);
  const o = new Object3D();
  trees.forEach((t, i) => {
    o.position.set(t.x, 0, t.z); o.rotation.set(0, t.k * 20, 0); o.scale.setScalar(t.s); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
  });
  pines.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.rotation.set(0, t.k * 20, 0); o.scale.set(t.s, t.s * (0.9 + t.k * 0.4), t.s); o.updateMatrix(); pineM.setMatrixAt(i, o.matrix); });
  rounds.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.rotation.set(t.k, t.k * 20, 0); o.scale.setScalar(t.s); o.updateMatrix(); roundM.setMatrixAt(i, o.matrix); });
  for (const m of [trunks, pineM, roundM]) { m.castShadow = true; m.receiveShadow = true; root.add(m); }
}

export function addHills(root, bbox, mats) {
  const rand = rng(7);
  const cx = (bbox.minX + bbox.maxX) / 2, cz = (bbox.minZ + bbox.maxZ) / 2;
  const geo = new ConeGeometry(1, 1, 7, 1);
  const n = 34;
  const im = new InstancedMesh(geo, mats.hill, n);
  const o = new Object3D();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.15;
    const r = 1100 + rand() * 250;
    const h = 60 + rand() * 120;
    o.position.set(cx + Math.cos(a) * r, h / 2 - 5, cz + Math.sin(a) * r);
    o.scale.set(160 + rand() * 160, h, 160 + rand() * 160);
    o.rotation.set(0, rand() * 6, 0);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  }
  root.add(im);
}

export function boundsOf(track) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const f of track.frames) {
    minX = Math.min(minX, f.p.x); maxX = Math.max(maxX, f.p.x);
    minZ = Math.min(minZ, f.p.z); maxZ = Math.max(maxZ, f.p.z);
  }
  return { minX, maxX, minZ, maxZ };
}

/** Großer Rasen-Untergrund. */
export function createGround(mats, size = 4000) {
  const g = new PlaneGeometry(size * 2, size * 2, 1, 1);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size / 4, uv.getY(i) * size / 4);
  const m = new Mesh(g, mats.grass);
  m.receiveShadow = true;
  return m;
}
