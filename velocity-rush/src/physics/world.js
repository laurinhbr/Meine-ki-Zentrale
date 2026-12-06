import RAPIER from '@dimforge/rapier3d-compat';
import { getSurface } from './surfaces.js';

let rapierReady = null;

/** Lädt Rapier (WebAssembly) genau einmal. */
export function loadRapier() {
  if (!rapierReady) {
    rapierReady = RAPIER.init().then(() => RAPIER);
  }
  return rapierReady;
}

/** Kollisionsgruppen (Bitmasken) */
export const GROUP_GROUND = 0x0001;
export const GROUP_CAR = 0x0002;
export const GROUP_PROPS = 0x0004;

export function groups(membership, filter) {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

/**
 * Hülle um die Rapier-Welt: fester Zeitschritt, Belagszuordnung,
 * Raycasts für die Radaufhängung und Kollisionsereignisse.
 */
export class PhysicsWorld {
  constructor(R, hz = 120) {
    this.R = R;
    this.hz = hz;
    this.dt = 1 / hz;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.dt;
    this.world.numSolverIterations = 6;
    this.eventQueue = new R.EventQueue(true);
    this.surfaceByHandle = new Map();
    this.vehicles = [];
    this.props = [];
    this.onImpact = null; // (staerke, collider) => void
    this.time = 0;
    this._ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this._groundPredicate = (c) => this.surfaceByHandle.has(c.handle);
  }

  /** Statischen Collider mit Belag anlegen. */
  addStatic(colliderDesc, surfaceId = 'asphalt', { drivable = true, friction } = {}) {
    const surf = getSurface(surfaceId);
    colliderDesc.setFriction(friction ?? (surf.id === 'asphalt' ? 0.6 : 0.5));
    colliderDesc.setRestitution(0.05);
    colliderDesc.setCollisionGroups(groups(GROUP_GROUND, GROUP_CAR | GROUP_PROPS));
    const col = this.world.createCollider(colliderDesc);
    if (drivable) this.surfaceByHandle.set(col.handle, surf);
    return col;
  }

  addTrimesh(vertices, indices, surfaceId, opts) {
    const R = this.R;
    const desc = R.ColliderDesc.trimesh(
      vertices instanceof Float32Array ? vertices : new Float32Array(vertices),
      indices instanceof Uint32Array ? indices : new Uint32Array(indices),
      R.TriMeshFlags.FIX_INTERNAL_EDGES,
    );
    return this.addStatic(desc, surfaceId, opts);
  }

  surfaceOf(collider) {
    return this.surfaceByHandle.get(collider.handle) || getSurface('asphalt');
  }

  /** Raycast nur gegen befahrbare (statische) Flächen. */
  castWheelRay(origin, dir, maxDist, excludeBody) {
    const ray = this._ray;
    ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
    ray.dir.x = dir.x; ray.dir.y = dir.y; ray.dir.z = dir.z;
    return this.world.castRayAndGetNormal(
      ray, maxDist, true, undefined, undefined, undefined, excludeBody, this._groundPredicate,
    );
  }

  addVehicle(v) { this.vehicles.push(v); }

  removeVehicle(v) {
    this.vehicles = this.vehicles.filter((x) => x !== v);
    v.destroy();
  }

  /** Ein fester Physikschritt. */
  step() {
    const dt = this.dt;
    for (const v of this.vehicles) v.preStep(dt);
    this.world.step(this.eventQueue);
    this.eventQueue.drainContactForceEvents((e) => {
      if (this.onImpact) this.onImpact(e.maxForceMagnitude(), e.collider1(), e.collider2());
    });
    for (const v of this.vehicles) v.postStep(dt);
    this.time += dt;
  }

  dispose() {
    this.world.free();
    this.eventQueue.free();
  }
}
