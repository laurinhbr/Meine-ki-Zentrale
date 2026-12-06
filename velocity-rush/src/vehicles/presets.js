/**
 * Fahrzeugdefinitionen. Aus wenigen anschaulichen Kenngrößen (Masse,
 * Gewichtsverteilung, Schwerpunkthöhe, Eigenfrequenz der Federung …)
 * werden alle physikalischen Parameter abgeleitet.
 */
const G = 9.81;

export function makeVehicleDef(spec) {
  const L = spec.wheelbase;
  const a = L * (1 - spec.weightFront); // Schwerpunkt -> Vorderachse
  const b = L * spec.weightFront;       // Schwerpunkt -> Hinterachse
  const h = spec.cgHeight;
  const staticLen = 0.22; // Abstand Federbeinaufnahme -> Radmitte im Stand

  const cornerMass = [spec.mass * spec.weightFront / 2, spec.mass * (1 - spec.weightFront) / 2];
  const wheels = [];
  const names = ['VL', 'VR', 'HL', 'HR'];
  for (let i = 0; i < 4; i++) {
    const axle = i < 2 ? 0 : 1;
    const side = i % 2 === 0 ? 1 : -1;
    const ax = axle === 0 ? spec.susp.front : spec.susp.rear;
    const wh = axle === 0 ? spec.wheel.front : spec.wheel.rear;
    const ty = axle === 0 ? spec.tires.front : spec.tires.rear;
    const m = cornerMass[axle];
    const omega = 2 * Math.PI * ax.freq;
    const k = m * omega * omega;                 // Federrate (N/m)
    const x0 = m * G / k;                         // statische Einfederung
    const crit = 2 * Math.sqrt(k * m);
    const track = axle === 0 ? spec.frontTrack : spec.rearTrack;
    const driven = spec.drivetrain.layout === 'AWD'
      || (spec.drivetrain.layout === 'RWD' && axle === 1)
      || (spec.drivetrain.layout === 'FWD' && axle === 0);
    wheels.push({
      name: names[i],
      axle, side,
      x: side * track / 2,
      y: -h + wh.radius + staticLen,
      z: axle === 0 ? a : -b,
      radius: wh.radius,
      width: wh.width,
      inertia: wh.inertia,
      restLength: staticLen + x0,
      maxCompression: x0 + ax.bumpTravel,
      springRate: k,
      bumpDamping: ax.zetaBump * crit,
      reboundDamping: ax.zetaRebound * crit,
      bumpStopRate: k * 5,
      rollCenterHeight: ax.rollCenter,
      steerable: axle === 0,
      driven,
      brakeShare: axle === 0 ? spec.brakes.bias / 2 : (1 - spec.brakes.bias) / 2,
      handbrake: axle === 1,
      tire: { ...ty, nominalLoad: m * G },
    });
  }

  // Karosserie-Kollisionsformen (Unterteil + Kabine), relativ zum Schwerpunkt
  const B = spec.body;
  const zFront = a + B.overhangFront;
  const zRear = -(b + B.overhangRear);
  const yGround = -h;
  const belt = yGround + B.beltHeight;
  const roof = yGround + B.height;
  const lowBottom = yGround + B.groundClearance;
  // Unterboden zwischen den Achsen tief, Überhänge vorn/hinten höher
  // (Böschungswinkel ≈ 12°, damit die Schnauze bei Landungen nicht sofort aufsetzt)
  const box = (z0, z1, y0, y1, hx, r) => ({ x: 0, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, r });
  const zMidF = a + 0.2, zMidR = -b - 0.2;
  const colliders = [
    box(zMidR, zMidF, lowBottom, belt, B.width / 2, 0.08),
    box(zMidF, zFront, lowBottom + 0.1, belt, B.width / 2 * 0.97, 0.1),
    box(zRear, zMidR, lowBottom + 0.1, belt, B.width / 2 * 0.97, 0.1),
    {
      x: 0, y: (belt + roof) / 2, z: (zFront + zRear) / 2 + B.cabinOffset,
      hx: B.width / 2 * 0.82, hy: (roof - belt) / 2, hz: B.cabinLength / 2, r: 0.1,
    },
  ];
  // Trägheitsmomente (Quader-Näherung, Masse etwas zur Mitte konzentriert)
  const lx = B.width, ly = B.height - B.groundClearance, lz = zFront - zRear;
  const kI = 0.82;
  const inertia = {
    x: kI * spec.mass / 12 * (ly * ly + lz * lz), // Nicken
    y: kI * spec.mass / 12 * (lx * lx + lz * lz), // Gieren
    z: kI * spec.mass / 12 * (lx * lx + ly * ly), // Wanken
  };

  return {
    id: spec.id,
    name: spec.name,
    tagline: spec.tagline,
    description: spec.description,
    layoutLabel: spec.layoutLabel,
    chassis: { mass: spec.mass, inertia, colliders },
    geometry: {
      wheelbase: L, frontTrack: spec.frontTrack, rearTrack: spec.rearTrack,
      frontAxleZ: a, rearAxleZ: -b, cgHeight: h,
      zFront, zRear, groundY: yGround,
    },
    engine: spec.engine,
    transmission: spec.transmission,
    drivetrain: spec.drivetrain,
    brakes: spec.brakes,
    steering: spec.steering,
    suspension: { frontAntiRoll: spec.antiRoll.front, rearAntiRoll: spec.antiRoll.rear },
    aero: spec.aero,
    wheels,
    body: B,
    visual: spec.visual,
    spec,
  };
}

// ---------------------------------------------------------------------
//  1) Leichter Sportwagen mit Hinterradantrieb
// ---------------------------------------------------------------------
const ARROW = {
  id: 'arrow',
  name: 'Arrow S2',
  tagline: 'Leichter Sportwagen · Hinterradantrieb',
  layoutLabel: 'Heckantrieb (RWD)',
  description: 'Leicht, verspielt und ehrlich. Gas in der Kurve schiebt das Heck heraus – perfekt zum Driften, verlangt aber Gefühl.',
  mass: 1120, weightFront: 0.47, cgHeight: 0.46,
  wheelbase: 2.42, frontTrack: 1.52, rearTrack: 1.54,
  body: {
    width: 1.80, height: 1.22, beltHeight: 0.74, groundClearance: 0.12,
    overhangFront: 0.86, overhangRear: 0.77, cabinLength: 1.85, cabinOffset: -0.28,
  },
  wheel: {
    front: { radius: 0.315, width: 0.225, inertia: 1.1 },
    rear: { radius: 0.32, width: 0.245, inertia: 1.2 },
  },
  susp: {
    front: { freq: 2.0, zetaBump: 0.32, zetaRebound: 0.55, bumpTravel: 0.09, rollCenter: 0.02 },
    rear: { freq: 2.2, zetaBump: 0.32, zetaRebound: 0.55, bumpTravel: 0.09, rollCenter: 0.03 },
  },
  antiRoll: { front: 15000, rear: 18000 },
  tires: {
    front: { mu: 1.10, peakSlipAngle: 0.13, peakSlipRatio: 0.11, shapeC: 1.45, shapeE: 0.2 },
    rear: { mu: 1.08, peakSlipAngle: 0.11, peakSlipRatio: 0.11, shapeC: 1.5, shapeE: 0.2 },
  },
  engine: {
    torqueCurve: [[1000, 185], [2000, 228], [3000, 255], [4000, 278], [5000, 292], [6000, 290], [7000, 274], [7600, 250], [8000, 215]],
    idleRpm: 900, redlineRpm: 7600, limiterRpm: 7900, inertia: 0.14,
    frictionTorque: 18, frictionPerRpm: 0.0055, turbo: 0,
    cylinders: 4, sound: { base: 0.9, rasp: 0.6, pitch: 1.0 },
  },
  transmission: {
    ratios: [3.54, 2.23, 1.63, 1.27, 1.04, 0.86], reverseRatio: 3.4, finalDrive: 4.1,
    efficiency: 0.9, shiftTime: 0.16, upshiftRpm: 7550, downshiftRpm: 2800, kickdownRpm: 4300, launchRpm: 4200,
  },
  drivetrain: { layout: 'RWD', rearDiff: { viscous: 60, lock: 0.35, preload: 80 } },
  brakes: { maxTorque: 5200, bias: 0.64, handbrakeTorque: 2600, abs: true, absSlip: 0.14 },
  steering: { maxAngle: 0.58, minAngle: 0.06, rate: 3.0, ackermann: 0.5, gripRef: 1.05, slipAllowance: 0.11 },
  aero: { dragArea: 0.62, liftArea: 0.12, frontBalance: 0.45, dragHeight: 0.1 },
  visual: { style: 'coupe', color: 0xe4472c, accent: 0x1b1b1f, rim: 0xc9ccd2, stripe: 0xffffff },
};

// ---------------------------------------------------------------------
//  2) Leistungsstarker Allrad-Supersportwagen
// ---------------------------------------------------------------------
const VORTEX = {
  id: 'vortex',
  name: 'Vortex GT',
  tagline: 'Supersportwagen · Allradantrieb',
  layoutLabel: 'Allrad (AWD)',
  description: 'Über 700 PS, Biturbo-V8 und Allrad. Brutale Traktion und viel Abtrieb – aber 1,6 Tonnen wollen eingebremst werden.',
  mass: 1620, weightFront: 0.43, cgHeight: 0.44,
  wheelbase: 2.65, frontTrack: 1.68, rearTrack: 1.64,
  body: {
    width: 1.98, height: 1.16, beltHeight: 0.72, groundClearance: 0.11,
    overhangFront: 0.98, overhangRear: 0.92, cabinLength: 1.9, cabinOffset: -0.05,
  },
  wheel: {
    front: { radius: 0.34, width: 0.265, inertia: 1.5 },
    rear: { radius: 0.355, width: 0.325, inertia: 1.8 },
  },
  susp: {
    front: { freq: 2.3, zetaBump: 0.35, zetaRebound: 0.6, bumpTravel: 0.08, rollCenter: 0.02 },
    rear: { freq: 2.5, zetaBump: 0.35, zetaRebound: 0.6, bumpTravel: 0.08, rollCenter: 0.03 },
  },
  antiRoll: { front: 30000, rear: 22000 },
  tires: {
    front: { mu: 1.22, peakSlipAngle: 0.11, peakSlipRatio: 0.1, shapeC: 1.45, shapeE: 0.2 },
    rear: { mu: 1.24, peakSlipAngle: 0.105, peakSlipRatio: 0.1, shapeC: 1.45, shapeE: 0.2 },
  },
  engine: {
    torqueCurve: [[1000, 330], [2000, 610], [2500, 780], [3000, 820], [4000, 830], [5000, 825], [6000, 800], [6800, 750], [7300, 690], [7600, 600]],
    idleRpm: 950, redlineRpm: 7300, limiterRpm: 7500, inertia: 0.24,
    frictionTorque: 25, frictionPerRpm: 0.007, turbo: 0.45, spoolTime: 0.35,
    cylinders: 8, sound: { base: 0.75, rasp: 0.45, pitch: 0.85 },
  },
  transmission: {
    ratios: [3.31, 2.13, 1.57, 1.24, 1.01, 0.84, 0.70], reverseRatio: 3.0, finalDrive: 3.45,
    efficiency: 0.88, shiftTime: 0.09, upshiftRpm: 7200, downshiftRpm: 2600, kickdownRpm: 4300, launchRpm: 3800,
  },
  drivetrain: {
    layout: 'AWD', frontSplit: 0.38,
    centerCoupling: { viscous: 120, lock: 0.25, preload: 60 },
    frontDiff: { viscous: 30, lock: 0.15, preload: 30 },
    rearDiff: { viscous: 80, lock: 0.35, preload: 80 },
  },
  brakes: { maxTorque: 9500, bias: 0.6, handbrakeTorque: 3000, abs: true, absSlip: 0.13 },
  steering: { maxAngle: 0.55, minAngle: 0.05, rate: 3.2, ackermann: 0.6, gripRef: 1.2, slipAllowance: 0.1 },
  aero: { dragArea: 0.74, liftArea: 1.0, frontBalance: 0.42, dragHeight: 0.08 },
  visual: { style: 'supercar', color: 0x1e63d6, accent: 0x111316, rim: 0x2a2d33, stripe: 0xf5c400 },
};

// ---------------------------------------------------------------------
//  3) Kompakter Rennwagen mit Frontantrieb
// ---------------------------------------------------------------------
const PULSE = {
  id: 'pulse',
  name: 'Pulse RC',
  tagline: 'Kompakter Rennwagen · Frontantrieb',
  layoutLabel: 'Frontantrieb (FWD)',
  description: 'Tourenwagen mit Sperrdifferenzial und straffem Fahrwerk. Zieht sich mit Gas aus der Kurve, schiebt am Limit über die Vorderräder.',
  mass: 1200, weightFront: 0.60, cgHeight: 0.49,
  wheelbase: 2.62, frontTrack: 1.60, rearTrack: 1.56,
  body: {
    width: 1.86, height: 1.38, beltHeight: 0.82, groundClearance: 0.10,
    overhangFront: 0.92, overhangRear: 0.76, cabinLength: 2.15, cabinOffset: -0.2,
  },
  wheel: {
    front: { radius: 0.33, width: 0.255, inertia: 1.2 },
    rear: { radius: 0.33, width: 0.255, inertia: 1.2 },
  },
  susp: {
    front: { freq: 2.6, zetaBump: 0.4, zetaRebound: 0.65, bumpTravel: 0.07, rollCenter: 0.02 },
    rear: { freq: 2.9, zetaBump: 0.4, zetaRebound: 0.65, bumpTravel: 0.07, rollCenter: 0.03 },
  },
  antiRoll: { front: 12000, rear: 38000 },
  tires: {
    front: { mu: 1.2, peakSlipAngle: 0.1, peakSlipRatio: 0.1, shapeC: 1.45, shapeE: 0.2 },
    rear: { mu: 1.2, peakSlipAngle: 0.1, peakSlipRatio: 0.1, shapeC: 1.45, shapeE: 0.2 },
  },
  engine: {
    torqueCurve: [[1000, 210], [1800, 330], [2200, 410], [3000, 440], [4000, 440], [5000, 435], [6000, 400], [6800, 350], [7200, 300]],
    idleRpm: 1000, redlineRpm: 6900, limiterRpm: 7100, inertia: 0.15,
    frictionTorque: 16, frictionPerRpm: 0.006, turbo: 0.6, spoolTime: 0.45,
    cylinders: 4, sound: { base: 1.0, rasp: 0.8, pitch: 1.1 },
  },
  transmission: {
    ratios: [3.0, 2.1, 1.62, 1.32, 1.11, 0.95], reverseRatio: 3.2, finalDrive: 4.0,
    efficiency: 0.92, shiftTime: 0.07, upshiftRpm: 6800, downshiftRpm: 2900, kickdownRpm: 4200, launchRpm: 4500,
  },
  drivetrain: { layout: 'FWD', frontDiff: { viscous: 90, lock: 0.45, preload: 100 } },
  brakes: { maxTorque: 6000, bias: 0.68, handbrakeTorque: 2800, abs: true, absSlip: 0.14 },
  steering: { maxAngle: 0.6, minAngle: 0.06, rate: 3.3, ackermann: 0.55, gripRef: 1.18, slipAllowance: 0.1 },
  aero: { dragArea: 0.78, liftArea: 0.45, frontBalance: 0.4, dragHeight: 0.12 },
  visual: { style: 'hatch', color: 0xf1f0ea, accent: 0x15171b, rim: 0xf5c400, stripe: 0x1aa3ff },
};

export const VEHICLE_SPECS = [ARROW, VORTEX, PULSE];
export const VEHICLES = VEHICLE_SPECS.map(makeVehicleDef);

export function getVehicleDef(id) {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}
