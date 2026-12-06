// Physiktests für Velocity Rush: Beschleunigung, Bremsweg, Kurvenverhalten,
// Gewichtsverlagerung, Sprünge, Untergründe, Überschlag.
// Aufruf:  npm test   (oder: node tests/physics-test.mjs [autoId])
import { createWorld, spawnCar, run, headingHold, deg, f } from './harness.mjs';

const only = process.argv[2];
const ids = only ? [only] : ['arrow', 'vortex', 'pulse'];
const results = {};

function accelTest(id) {
  const p = createWorld();
  const car = spawnCar(p, id);
  run(p, car, 0.5, () => ({}));
  const t0 = p.time;
  let t100 = null, t200 = null, tQuarter = null, vQuarter = 0;
  const z0 = car.pos.z;
  const shifts = [];
  let lastGear = car.gear;
  let maxSlip = 0;
  run(p, car, 70, (t, c) => ({ throttle: 1, steer: headingHold(c) }), (t, c) => {
    const kmh = c.forwardSpeed * 3.6;
    if (t100 === null && kmh >= 100) t100 = t - t0;
    if (t200 === null && kmh >= 200) t200 = t - t0;
    if (tQuarter === null && c.pos.z - z0 >= 402.3) { tQuarter = t - t0; vQuarter = kmh; }
    if (c.gear !== lastGear) { shifts.push(`${lastGear}->${c.gear}@${Math.round(kmh)}`); lastGear = c.gear; }
    if (t - t0 < 3) for (const w of c.wheels) if (w.driven) maxSlip = Math.max(maxSlip, w.slipRatio);
  });
  return { t100, t200, tQuarter, vQuarter, vmax: car.forwardSpeed * 3.6, shifts, maxSlip, latDev: car.pos.x };
}

function brakeTest(id, abs = true) {
  const p = createWorld();
  const car = spawnCar(p, id, { speed: 110 / 3.6 });
  car.settings.abs = abs;
  run(p, car, 1.0, (t, c) => ({ throttle: c.forwardSpeed < 108 / 3.6 ? 0.6 : 0, steer: headingHold(c) }));
  // auf exakt 100 km/h ausrollen lassen
  run(p, car, 10, (t, c) => ({ steer: headingHold(c) }), (t, c) => c.forwardSpeed <= 100 / 3.6);
  const z0 = car.pos.z;
  const t0 = p.time;
  let maxDecel = 0, loads = null, pitch = 0;
  const m = car.def.chassis.mass;
  run(p, car, 15, (t, c) => ({ brake: 1, steer: headingHold(c) }), (t, c) => {
    const d = -c.gForceSmooth.z;
    if (d > maxDecel) maxDecel = d;
    if (!loads && c.forwardSpeed < 60 / 3.6) {
      loads = c.wheels.map((w) => w.Fz);
      pitch = Math.asin(Math.max(-1, Math.min(1, c.fwd.y)));
    }
    return c.forwardSpeed < 0.05;
  });
  const dist = car.pos.z - z0;
  const g = car.def.geometry;
  const front = loads ? loads[0] + loads[1] : 0;
  const staticFront = m * 9.81 * car.def.spec.weightFront;
  const measuredTransfer = front - staticFront;
  const theoryTransfer = m * maxDecel * 9.81 * g.cgHeight / g.wheelbase;
  return { dist, time: p.time - t0, maxDecel, measuredTransfer, theoryTransfer, pitchDeg: deg(pitch), lateral: car.pos.x };
}

/** Lenkwinkelrampe bei konstanter Geschwindigkeit -> maximale Querbeschleunigung. */
function skidpadTest(id, surface = 'asphalt', speed = 22) {
  const p = createWorld({ surface });
  const car = spawnCar(p, id, { speed });
  let maxLat = 0, latAtMax = null;
  let steer = 0;
  const T = 9;
  let integ = 0;
  let frontSlip = 0, rearSlip = 0;
  run(p, car, T, (t, c) => {
    steer = Math.min(1, t / (T * 0.8));
    const e = speed - c.forwardSpeed;
    integ += e / 120;
    return { throttle: Math.max(0, Math.min(1, e * 0.8 + integ * 0.4)), brake: Math.max(0, Math.min(1, -e * 0.3)), steer };
  }, (t, c) => {
    const lat = Math.abs(c.gForceSmooth.x);
    if (lat > maxLat && t > 1) {
      maxLat = lat;
      frontSlip = deg(Math.abs(c.wheels[0].slipAngle + c.wheels[1].slipAngle) / 2);
      rearSlip = deg(Math.abs(c.wheels[2].slipAngle + c.wheels[3].slipAngle) / 2);
      latAtMax = { steerDeg: deg(c.steerAngle), speed: c.forwardSpeed * 3.6, beta: deg(c.bodySlipAngle), roll: deg(Math.asin(c.left.y)) };
    }
  });
  return { maxLat, ...latAtMax, frontSlip, rearSlip, spun: Math.abs(car.bodySlipAngle) > 0.6 };
}

/** Sprung über einen Kicker. */
function jumpTest(id, speed = 27) {
  const p = createWorld({ ramps: [{ z0: 60, length: 9, height: 1.4, width: 8 }] });
  const car = spawnCar(p, id, { speed });
  let air = 0, airStart = null, maxComp = 0, maxG = 0, maxH = 0, landed = false, airborneDone = false;
  let maxPitch = 0;
  run(p, car, 7, (t, c) => ({ throttle: c.forwardSpeed < speed ? 0.7 : 0, steer: headingHold(c) }), (t, c) => {
    const n = c.wheelsOnGround;
    if (c.pos.z > 69 && n === 0 && airStart === null) airStart = t;
    if (airStart !== null && !airborneDone && n > 0 && t - airStart > 0.1) { air = t - airStart; airborneDone = true; }
    if (airborneDone && t - airStart < air + 1.0) {
      for (const w of c.wheels) maxComp = Math.max(maxComp, w.compression / w.maxCompression);
      maxG = Math.max(maxG, c.gForce.y);
    }
    if (airStart !== null) maxH = Math.max(maxH, c.pos.y - c.def.geometry.cgHeight);
    maxPitch = Math.max(maxPitch, Math.abs(deg(Math.asin(c.fwd.y))));
  });
  return { air, dist: car.pos.z, maxComp, maxG, maxH, maxPitch, upright: car.up.y > 0.9, finalSpeed: car.forwardSpeed * 3.6 };
}

/** Einseitige Rampe: linke Räder fahren auf einen hohen Keil -> Überschlag möglich. */
function rollTest(id, speed = 30) {
  const p = createWorld({ ramps: [{ z0: 50, length: 6, height: 1.6, xMin: 0.1, xMax: 3 }] });
  const car = spawnCar(p, id, { speed });
  let maxRoll = 0;
  run(p, car, 6, (t, c) => ({ steer: c.pos.z < 45 ? headingHold(c) : 0 }), (t, c) => {
    maxRoll = Math.max(maxRoll, Math.acos(Math.max(-1, Math.min(1, c.up.y))));
  });
  return { maxRollDeg: deg(maxRoll), upsideDown: car.isUpsideDown(), finalUpY: car.up.y };
}

/** Power-Oversteer: Kurve im 2. Gang mit Vollgas. */
function powerTest(id, tcs = true) {
  const p = createWorld();
  const car = spawnCar(p, id, { speed: 14 });
  car.settings.tcs = tcs;
  let maxBeta = 0, maxRear = 0, maxFront = 0;
  run(p, car, 1, (t, c) => ({ steer: headingHold(c), throttle: 0.2 }));
  run(p, car, 4, () => ({ steer: 0.7, throttle: 1 }), (t, c) => {
    maxBeta = Math.max(maxBeta, Math.abs(deg(c.bodySlipAngle)));
    maxRear = Math.max(maxRear, deg(Math.abs(c.wheels[2].slipAngle + c.wheels[3].slipAngle) / 2));
    maxFront = Math.max(maxFront, deg(Math.abs(c.wheels[0].slipAngle + c.wheels[1].slipAngle) / 2));
  });
  return { maxBeta, maxFront, maxRear };
}

/** Handbremse bei Tempo 70 mit Lenkeinschlag -> Drift/Dreher. */
function handbrakeTest(id) {
  const p = createWorld();
  const car = spawnCar(p, id, { speed: 20 });
  let maxBeta = 0;
  run(p, car, 0.5, (t, c) => ({ steer: headingHold(c), throttle: 0.3 }));
  run(p, car, 2.5, (t) => ({ steer: 0.6, handbrake: t < p.time ? 0 : 1 }), (t, c) => {
    maxBeta = Math.max(maxBeta, Math.abs(deg(c.bodySlipAngle)));
  });
  return { maxBeta };
}

for (const id of ids) {
  const r = {};
  r.accel = accelTest(id);
  r.brake = brakeTest(id, true);
  r.brakeNoAbs = brakeTest(id, false);
  r.skid = skidpadTest(id, 'asphalt');
  r.skidGravel = skidpadTest(id, 'gravel', 16);
  r.skidGrass = skidpadTest(id, 'grass', 16);
  r.jump = jumpTest(id);
  r.roll = rollTest(id);
  r.power = powerTest(id, true);
  r.powerOff = powerTest(id, false);
  r.handbrake = handbrakeTest(id);
  results[id] = r;

  console.log(`\n=== ${id.toUpperCase()} ===`);
  const a = r.accel;
  console.log(`Beschleunigung: 0-100 ${f(a.t100)} s | 0-200 ${f(a.t200)} s | 400 m ${f(a.tQuarter)} s @ ${f(a.vQuarter, 0)} km/h | Vmax(70 s) ${f(a.vmax, 0)} km/h | max. Antriebsschlupf ${f(a.maxSlip)} | Spurabweichung ${f(a.latDev)} m`);
  console.log(`  Schaltvorgänge: ${a.shifts.join(', ')}`);
  const b = r.brake;
  console.log(`Bremsen 100-0 (ABS): ${f(b.dist, 1)} m, ${f(b.time)} s, max ${f(b.maxDecel)} g | ohne ABS: ${f(r.brakeNoAbs.dist, 1)} m`);
  console.log(`Gewichtsverlagerung beim Bremsen: gemessen +${f(b.measuredTransfer, 0)} N vorne | Theorie m·a·h/L = ${f(b.theoryTransfer, 0)} N | Nickwinkel ${f(b.pitchDeg)}°`);
  const s = r.skid;
  console.log(`Kreisfahrt Asphalt: max ${f(s.maxLat)} g bei ${f(s.speed, 0)} km/h, Lenkwinkel ${f(s.steerDeg, 1)}°, Schräglauf vorne ${f(s.frontSlip, 1)}° / hinten ${f(s.rearSlip, 1)}°, Schwimmwinkel ${f(s.beta, 1)}°, Wanken ${f(s.roll, 1)}°${s.spun ? ' (gedreht!)' : ''}`);
  console.log(`Kreisfahrt Schotter: max ${f(r.skidGravel.maxLat)} g | Gras: max ${f(r.skidGrass.maxLat)} g`);
  const j = r.jump;
  console.log(`Sprung (97 km/h, 1,4 m Kicker): Flugzeit ${f(j.air)} s, max Höhe ${f(j.maxH)} m, max Nickwinkel ${f(j.maxPitch, 1)}°, Landung max Federweg ${f(j.maxComp * 100, 0)} %, max ${f(j.maxG, 1)} g vertikal, aufrecht: ${j.upright}`);
  console.log(`Einseitige Rampe (108 km/h): max Rollwinkel ${f(r.roll.maxRollDeg, 0)}°, auf dem Dach: ${r.roll.upsideDown}`);
  console.log(`Vollgas in Kurve (2. Gang, TCS an): Schwimmwinkel max ${f(r.power.maxBeta, 1)}°, Schräglauf vorne ${f(r.power.maxFront, 1)}° / hinten ${f(r.power.maxRear, 1)}°`);
  console.log(`Vollgas in Kurve (2. Gang, TCS aus): Schwimmwinkel max ${f(r.powerOff.maxBeta, 1)}°, Schräglauf vorne ${f(r.powerOff.maxFront, 1)}° / hinten ${f(r.powerOff.maxRear, 1)}°`);
  console.log(`Handbremse + Lenken bei 72 km/h: max Schwimmwinkel ${f(r.handbrake.maxBeta, 0)}°`);
}

// ---------------------------------------------------------------------
// Zusatztests: Rückwärtsfahren, Rangieren, Spurwechsel bei Vollgas-Tempo
// ---------------------------------------------------------------------
console.log('\n=== Zusatztests ===');
for (const id of ids) {
  // Rückwärts: Bremse im Stand halten
  let p = createWorld();
  let car = spawnCar(p, id);
  run(p, car, 0.5, () => ({}));
  run(p, car, 4, () => ({ brake: 1 }));
  const revSpeed = car.forwardSpeed * 3.6;
  const revGear = car.gear;

  // Rangieren: 2 m/s mit vollem Lenkeinschlag -> Wendekreis und Ruhe (kein Zittern)
  p = createWorld();
  car = spawnCar(p, id);
  run(p, car, 0.5, () => ({}));
  let yawJitter = 0, lastYawRate = null;
  run(p, car, 8, (t, c) => ({ throttle: c.forwardSpeed < 2 ? 0.25 : 0, brake: c.forwardSpeed > 2.5 ? 0.3 : 0, steer: 1 }), (t, c) => {
    if (t > 4) {
      if (lastYawRate !== null) yawJitter = Math.max(yawJitter, Math.abs(c.angVel.y - lastYawRate));
      lastYawRate = c.angVel.y;
    }
  });
  const turnRadius = Math.abs(car.forwardSpeed / (car.angVel.y || 1e-6));

  // Spurwechsel bei 180 km/h: Lenkimpuls, danach muss das Auto ruhig geradeaus laufen
  p = createWorld();
  car = spawnCar(p, id, { speed: 50 });
  run(p, car, 1, (t, c) => ({ throttle: 0.6, steer: headingHold(c) }));
  const t0 = p.time;
  let maxYaw = 0, settle = 0;
  run(p, car, 5, (t, c) => {
    const dt = t - t0;
    const steer = dt < 0.4 ? 0.35 : dt < 0.8 ? -0.35 : 0;
    return { throttle: 0.6, steer };
  }, (t, c) => {
    maxYaw = Math.max(maxYaw, Math.abs(c.angVel.y));
    if (t - t0 > 3) settle = Math.max(settle, Math.abs(c.angVel.y));
  });
  console.log(`${id}: Rückwärts ${f(revSpeed, 1)} km/h (Gang ${revGear}) | Wendekreis-Radius ${f(turnRadius, 1)} m, Gierraten-Sprung max ${f(yawJitter, 4)} rad/s | Spurwechsel 180 km/h: max Gierrate ${f(maxYaw)} rad/s, nach 2 s ${f(settle, 4)} rad/s`);
}
