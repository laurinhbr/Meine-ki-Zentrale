// Hilfsfunktionen für die Physiktests (laufen in Node, ohne Browser)
import { Quaternion, Vector3 } from 'three';
import { loadRapier, PhysicsWorld } from '../src/physics/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { getVehicleDef } from '../src/vehicles/presets.js';

export const R = await loadRapier();

/** Testwelt: große ebene Fläche mit wählbarem Belag. */
export function createWorld({ surface = "asphalt", ramps = [] } = {}) {
  const physics = new PhysicsWorld(R, 120);
  physics.addStatic(R.ColliderDesc.cuboid(9000, 0.5, 9000).setTranslation(0, -0.5, 0), surface);
  for (const r of ramps) addRamp(physics, r);
  return physics;
}

/** Keil-Rampe (Kicker): steigt von z0 bis z0+length auf height an, dahinter senkrecht. */
export function addRamp(physics, { x = 0, z0, length, height, width = 6, surface = 'asphalt', xMin, xMax }) {
  const x0 = xMin ?? x - width / 2, x1 = xMax ?? x + width / 2;
  const z1 = z0 + length;
  const v = [
    x0, 0, z0, x1, 0, z0, // 0,1 vorne unten
    x0, height, z1, x1, height, z1, // 2,3 hinten oben
    x0, 0, z1, x1, 0, z1, // 4,5 hinten unten
  ];
  const idx = [
    0, 2, 1, 1, 2, 3, // Rampenfläche
    4, 5, 2, 5, 3, 2, // Rückwand
    0, 4, 2, 1, 3, 5, // Seiten
  ];
  return physics.addTrimesh(new Float32Array(v), new Uint32Array(idx), surface);
}

export function spawnCar(physics, id, { x = 0, z = 0, yaw = 0, speed = 0 } = {}) {
  const def = getVehicleDef(id);
  const car = new Vehicle(physics, def);
  physics.addVehicle(car);
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  car.reset(new Vector3(x, def.geometry.cgHeight + 0.03, z), q);
  if (speed) {
    const v = new Vector3(0, 0, speed).applyQuaternion(q);
    car.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    for (const w of car.wheels) w.omega = speed / w.radius;
  }
  return car;
}

/** Simuliert, bis cond() true liefert oder maxTime erreicht ist. */
export function run(physics, car, seconds, control, onStep) {
  const steps = Math.round(seconds * physics.hz);
  for (let i = 0; i < steps; i++) {
    if (control) car.setInput(control(physics.time, car) || {});
    physics.step();
    if (onStep && onStep(physics.time, car) === true) return true;
    if (!Number.isFinite(car.pos.x) || !Number.isFinite(car.vel.x)) throw new Error('NaN im Zustand');
  }
  return false;
}

/** Hält die Fahrtrichtung (Gierwinkel) per P-Regler. */
export function headingHold(car, targetYaw = 0) {
  const yaw = Math.atan2(car.fwd.x, car.fwd.z);
  let e = targetYaw - yaw;
  while (e > Math.PI) e -= 2 * Math.PI;
  while (e < -Math.PI) e += 2 * Math.PI;
  const yawRate = car.angVel.y;
  return Math.max(-1, Math.min(1, e * 3 - yawRate * 0.6));
}

export function deg(r) { return r * 180 / Math.PI; }
export function f(n, d = 2) { return Number.isFinite(n) ? n.toFixed(d) : String(n); }
