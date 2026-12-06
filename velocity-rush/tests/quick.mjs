import { createWorld, spawnCar, run, f } from './harness.mjs';
for (const id of ['arrow','vortex','pulse']) {
  const p = createWorld();
  const car = spawnCar(p, id);
  run(p, car, 3, () => ({}));
  const p0 = car.pos.clone();
  run(p, car, 5, () => ({}));
  const drift = car.pos.distanceTo(p0);
  const m = car.def.chassis.mass, wf = car.def.spec.weightFront;
  console.log(id, 'h', f(car.pos.y,3), 'drift', f(drift,4), 'v', f(car.speed,4), 'Fz', car.wheels.map(w=>f(w.Fz,0)).join('/'), 'exp', f(m*9.81*wf/2,0), f(m*9.81*(1-wf)/2,0), 'comp', car.wheels.map(w=>f(w.compression,3)).join('/'), 'rpm', f(car.rpm,0), 'gear', car.gear);
}
