// Fährt die Teststrecke mit dem Autopiloten ab: Rundenzeit, Checkpoints, Sprung, Stabilität.
// Aufruf: node tests/track-test.mjs [autoId]
import { R, f } from './harness.mjs';
import { PhysicsWorld } from '../src/physics/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { getVehicleDef } from '../src/vehicles/presets.js';
import { buildTrack } from '../src/track/trackBuilder.js';
import { addTrackToPhysics } from '../src/track/trackPhysics.js';
import { RING_DEF } from '../src/track/tracks.js';
import { TimeTrial } from '../src/game/race.js';
import { Autopilot } from '../src/game/autopilot.js';

const t0 = Date.now();
const track = buildTrack(structuredClone(RING_DEF));
console.log(`Strecke: ${f(track.length, 0)} m, ${track.frames.length} Punkte, ${track.checkpoints.length} Checkpoints, Aufbau ${Date.now() - t0} ms`);
for (const [id, b] of Object.entries(track.surfaces)) console.log(`  Belag ${id}: ${b.indices.length / 3} Dreiecke`);

const ids = process.argv[2] ? [process.argv[2]] : ['arrow', 'vortex', 'pulse'];
for (const id of ids) {
  const physics = new PhysicsWorld(R, 120);
  addTrackToPhysics(physics, track);
  const car = new Vehicle(physics, getVehicleDef(id));
  physics.addVehicle(car);
  const race = new TimeTrial(track, { laps: 1 });
  const pose = race.startPose(car);
  car.reset(pose.pos, pose.quat);
  const bot = new Autopilot(track, car);
  const cps = [];
  let finish = null;
  race.on('checkpoint', (e) => cps.push(e.time));
  race.on('finish', (e) => { finish = e.time; });
  let maxAir = 0, air = 0, maxComp = 0, upsideDown = 0, offTrack = 0, maxSpeed = 0, maxLat = 0, impacts = 0;
  const events = [];
  let wasOff = false;
  physics.onImpact = (force) => {
    if (force > car.mass * 30) { impacts++; if (events.length < 12) events.push(`Einschlag ${f(force / 1000, 0)} kN bei s=${f(race.progressS, 0)} (t=${f(physics.time, 1)})`); }
  };
  const wall = Date.now();
  let steps = 0;
  while (race.state !== 'finished' && physics.time < 240) {
    car.setInput(race.state === 'running' ? bot.control() : {});
    physics.step();
    race.update(physics.dt, car);
    steps++;
    if (car.wheelsOnGround === 0) { air += physics.dt; maxAir = Math.max(maxAir, air); } else air = 0;
    for (const w of car.wheels) maxComp = Math.max(maxComp, w.compression / w.maxCompression);
    if (car.isUpsideDown()) upsideDown++;
    const off = Math.abs(race.lateral) > track.frames[race.hint].hw + 3;
    if (off) offTrack++;
    if (off && !wasOff && events.length < 12) events.push(`neben der Strecke bei s=${f(race.progressS, 0)} (t=${f(physics.time, 1)}, quer ${f(race.lateral, 1)} m)`);
    wasOff = off;
    maxSpeed = Math.max(maxSpeed, car.forwardSpeed * 3.6);
    maxLat = Math.max(maxLat, Math.abs(car.gForceSmooth.x));
    if (!Number.isFinite(car.pos.x)) throw new Error('NaN');
  }
  const ms = (Date.now() - wall) / steps;
  console.log(`\n${id}: ${finish ? 'Ziel in ' + f(finish, 2) + ' s' : 'NICHT im Ziel (Distanz ' + f(race.distance, 0) + ' m)'} | Checkpoints ${cps.map((t) => f(t, 1)).join(' / ')}`);
  console.log(`  Vmax ${f(maxSpeed, 0)} km/h | max quer ${f(maxLat, 2)} g | längste Flugphase ${f(maxAir, 2)} s | max Federweg ${f(maxComp * 100, 0)} % | auf dem Dach ${upsideDown} Schritte | neben der Strecke ${f(offTrack / 120, 1)} s | harte Einschläge ${impacts}`);
  for (const e of events) console.log('    · ' + e);
  console.log(`  Rechenzeit Physik: ${f(ms, 3)} ms pro Schritt (Budget bei 120 Hz: 8,3 ms)`);
}
