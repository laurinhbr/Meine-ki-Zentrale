/**
 * Testgelände: große Asphaltfläche zum freien Fahren und Ausprobieren der
 * Physik – mit Kreisbahn (Skidpad), Slalom, Bremszone, zwei Sprungrampen,
 * Bodenwellen sowie Schotter- und Rasenflächen.
 */
import {
  Group, Mesh, InstancedMesh, Object3D, PlaneGeometry, RingGeometry, ConeGeometry, BoxGeometry,
  BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Vector3, Quaternion,
} from 'three';
import { GROUP_PROPS, GROUP_GROUND, GROUP_CAR, groups } from '../physics/world.js';
import { addGroundPlane } from './trackPhysics.js';

const PAD = { x0: -180, x1: 180, z0: -140, z1: 140, top: 0.02 };
const GRAVEL = { x0: 180, x1: 320, z0: -140, z1: 60, top: 0.02 };
const RUNWAY = { x0: -12, x1: 12, z0: -1000, z1: -140, top: 0.02 };

export const PROVING_GROUND = {
  id: 'proving',
  name: 'Testgelände',
  subtitle: 'Freies Fahren',
  description: 'Asphaltfläche mit Kreisbahn, Slalom, Bremszone, zwei Sprungrampen, Bodenwellen, Schotter und Rasen. Ohne Zeitmessung.',
  spawn: { x: 0, z: -110, yaw: 0 },
};

/** Rampe (gewölbtes Profil) als Dreiecksnetz. Richtung +z, Ursprung = Rampenanfang. */
function rampMesh(cx, z0, width, length, height, baseY) {
  const n = 12;
  const pos = [], idx = [], uv = [];
  const hw = width / 2;
  const rows = [];
  for (let j = 0; j <= n; j++) {
    const t = j / n;
    const z = z0 + length * t;
    const y = baseY + height * t * t;
    rows.push({ z, y });
  }
  const push = (x, y, z, u, v) => { pos.push(x, y, z); uv.push(u, v); return pos.length / 3 - 1; };
  for (let j = 0; j < n; j++) {
    const a = rows[j], b = rows[j + 1];
    const v0 = (a.z - z0) / 6, v1 = (b.z - z0) / 6;
    const i0 = push(cx + hw, a.y, a.z, 0, v0), i1 = push(cx - hw, a.y, a.z, 1, v0);
    const i2 = push(cx + hw, b.y, b.z, 0, v1), i3 = push(cx - hw, b.y, b.z, 1, v1);
    idx.push(i0, i2, i1, i1, i2, i3);
    // Seiten
    const l0 = push(cx - hw, baseY - 0.05, a.z, 0, 0), l1 = push(cx - hw, a.y, a.z, 0, 1), l2 = push(cx - hw, baseY - 0.05, b.z, 1, 0), l3 = push(cx - hw, b.y, b.z, 1, 1);
    idx.push(l0, l2, l1, l1, l2, l3);
    const r0 = push(cx + hw, baseY - 0.05, a.z, 0, 0), r1 = push(cx + hw, a.y, a.z, 0, 1), r2 = push(cx + hw, baseY - 0.05, b.z, 1, 0), r3 = push(cx + hw, b.y, b.z, 1, 1);
    idx.push(r0, r1, r2, r1, r3, r2);
  }
  const e = rows[n];
  const b0 = push(cx + hw, baseY - 0.05, e.z, 0, 0), b1 = push(cx - hw, baseY - 0.05, e.z, 1, 0), b2 = push(cx + hw, e.y, e.z, 0, 1), b3 = push(cx - hw, e.y, e.z, 1, 1);
  idx.push(b0, b2, b1, b1, b2, b3);
  return { positions: pos, indices: idx, uvs: uv, rows: rows.map((r) => ({ ...r, hw, cx })) };
}

/** Bodenwellen-Streifen (sinusförmig). */
function bumpsMesh(x0, x1, z0, z1, amp, wave, baseY) {
  const nz = Math.round((z1 - z0) / 0.75);
  const pos = [], idx = [], uv = [];
  for (let j = 0; j <= nz; j++) {
    const z = z0 + (z1 - z0) * (j / nz);
    const t = (z - z0) / (z1 - z0);
    const fade = Math.min(1, t * 8, (1 - t) * 8);
    const y = baseY + amp * fade * (0.5 - 0.5 * Math.cos((2 * Math.PI * (z - z0)) / wave));
    pos.push(x1, y, z, x0, y, z);
    uv.push(0, (z - z0) / 6, (x1 - x0) / 6, (z - z0) / 6);
  }
  for (let j = 0; j < nz; j++) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  return { positions: pos, indices: idx, uvs: uv };
}

export function buildProvingGround() {
  const ramps = [
    { ...rampMesh(40, -70, 7, 10, 0.55, PAD.top), label: 'klein' },
    { ...rampMesh(-40, -80, 8, 16, 1.3, PAD.top), label: 'groß' },
  ];
  const bumps = bumpsMesh(140, 160, -110, 60, 0.12, 5.5, PAD.top);
  const cones = [];
  // Slalom (18 m Abstand)
  for (let i = 0; i < 12; i++) cones.push({ x: 95, z: -100 + i * 18 });
  // Kreisbahn R = 40 m
  const sk = { x: -95, z: 40, r: 40 };
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    cones.push({ x: sk.x + Math.cos(a) * (sk.r - 4.5), z: sk.z + Math.sin(a) * (sk.r - 4.5) });
  }
  // Bremszone (Gasse auf der Startbahn)
  for (let i = 0; i < 6; i++) for (const x of [-7, 7]) cones.push({ x, z: -300 - i * 10 });
  return { pad: PAD, gravel: GRAVEL, runway: RUNWAY, ramps, bumps, cones, skidpad: sk };
}

export function addProvingGroundPhysics(physics, pg) {
  const R = physics.R;
  addGroundPlane(physics, 'grass');
  const slab = (a, surface) => {
    const hx = (a.x1 - a.x0) / 2, hz = (a.z1 - a.z0) / 2;
    physics.addStatic(R.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation((a.x0 + a.x1) / 2, a.top - 0.5, (a.z0 + a.z1) / 2), surface);
  };
  slab(pg.pad, 'asphalt');
  slab(pg.gravel, 'gravel');
  slab(pg.runway, 'asphalt');
  for (const r of pg.ramps) physics.addTrimesh(new Float32Array(r.positions), new Uint32Array(r.indices), 'asphalt');
  physics.addTrimesh(new Float32Array(pg.bumps.positions), new Uint32Array(pg.bumps.indices), 'asphalt');
  // Leitkegel als bewegliche Körper (können umgefahren werden)
  const coneBodies = [];
  for (const c of pg.cones) {
    const body = physics.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(c.x, pg.pad.top + 0.36, c.z).setLinearDamping(0.2).setAngularDamping(0.4));
    physics.world.createCollider(
      R.ColliderDesc.cone(0.34, 0.17).setDensity(160).setFriction(0.7).setRestitution(0.2)
        .setCollisionGroups(groups(GROUP_PROPS, GROUP_GROUND | GROUP_CAR | GROUP_PROPS)),
      body,
    );
    coneBodies.push({ body, home: { x: c.x, y: pg.pad.top + 0.36, z: c.z } });
  }
  return { coneBodies };
}

export function resetCones(physicsData) {
  for (const c of physicsData.coneBodies) {
    c.body.setTranslation(c.home, true);
    c.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
}

// ---------------------------------------------------------------------------
//  Darstellung
// ---------------------------------------------------------------------------
export function createProvingGroundView(pg, mats) {
  const root = new Group();
  const slab = (a, mat, uvScale) => {
    const w = a.x1 - a.x0, d = a.z1 - a.z0;
    const g = new PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / uvScale, uv.getY(i) * d / uvScale);
    const m = new Mesh(g, mat);
    m.position.set((a.x0 + a.x1) / 2, a.top, (a.z0 + a.z1) / 2);
    m.receiveShadow = true;
    root.add(m);
  };
  slab(pg.pad, mats.pad, 12);
  slab(pg.gravel, mats.gravel, 5);
  slab(pg.runway, mats.pad, 12);

  const paint = new MeshStandardMaterial({ color: 0xf1f1ea, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const paintYellow = new MeshStandardMaterial({ color: 0xf2c233, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const line = (x, z, w, d, mat = paint) => {
    const g = new PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const m = new Mesh(g, mat);
    m.position.set(x, pg.pad.top + 0.003, z);
    m.receiveShadow = true;
    root.add(m);
  };
  // Kreisbahn-Markierung
  for (const [r0, r1] of [[pg.skidpad.r - 0.15, pg.skidpad.r + 0.15], [pg.skidpad.r - 9.15, pg.skidpad.r - 8.85]]) {
    const g = new RingGeometry(r0, r1, 128);
    g.rotateX(-Math.PI / 2);
    const m = new Mesh(g, paint);
    m.position.set(pg.skidpad.x, pg.pad.top + 0.003, pg.skidpad.z);
    root.add(m);
  }
  // Startbahn: Mittellinie, Entfernungsmarken alle 100 m
  for (let z = pg.runway.z0 + 10; z < pg.runway.z1; z += 12) line(0, z, 0.25, 6);
  for (let k = 0; k <= 8; k++) line(0, pg.runway.z0 + 60 + k * 100, 22, 0.5, k === 0 ? paintYellow : paint);
  // Bremszone
  line(0, -300, 16, 0.8, paintYellow);
  // Randlinien Fläche
  line(0, pg.pad.z0 + 1, pg.pad.x1 - pg.pad.x0 - 2, 0.3);
  line(0, pg.pad.z1 - 1, pg.pad.x1 - pg.pad.x0 - 2, 0.3);

  // Rampen
  for (const r of pg.ramps) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(r.positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(r.uvs, 2));
    g.setIndex(r.indices);
    g.computeVertexNormals();
    const m = new Mesh(g, mats.rampSide);
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
  }
  // Bodenwellen
  {
    const b = pg.bumps;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(b.positions, 3));
    g.setAttribute('uv', new Float32BufferAttribute(b.uvs, 2));
    g.setIndex(b.indices);
    g.computeVertexNormals();
    const m = new Mesh(g, mats.ramp);
    m.position.y = 0.004;
    m.receiveShadow = true;
    root.add(m);
  }
  // Leitkegel (Instanzen, werden jedes Bild aus der Physik aktualisiert)
  const coneGeo = new ConeGeometry(0.17, 0.68, 14);
  const cones = new InstancedMesh(coneGeo, mats.cone, pg.cones.length);
  const bases = new InstancedMesh(new BoxGeometry(0.4, 0.04, 0.4), mats.dark, pg.cones.length);
  cones.castShadow = true;
  bases.castShadow = true;
  root.add(cones, bases);
  const o = new Object3D();
  const off = new Vector3();
  const q = new Quaternion();
  const update = (physicsData) => {
    physicsData.coneBodies.forEach((c, i) => {
      const t = c.body.translation(), r = c.body.rotation();
      q.set(r.x, r.y, r.z, r.w);
      o.position.set(t.x, t.y, t.z);
      o.quaternion.copy(q);
      o.updateMatrix();
      cones.setMatrixAt(i, o.matrix);
      off.set(0, -0.32, 0).applyQuaternion(q);
      o.position.set(t.x + off.x, t.y + off.y, t.z + off.z);
      o.updateMatrix();
      bases.setMatrixAt(i, o.matrix);
    });
    cones.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.needsUpdate = true;
  };
  return { root, update };
}
