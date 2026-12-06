/**
 * Streckendefinitionen.
 *
 * Koordinaten: x = Osten, z = Süden, y = Höhe. Richtung "heading" in Radiant,
 * 0 = Osten. Kurven: angle > 0 = Linkskurve, < 0 = Rechtskurve.
 * y = Höhe am Segmentende, bank = Querneigung (Grad, zur Kurveninnenseite).
 */
const gravelTrap = (width = 16) => ({ width, surface: 'gravel' });

export const RING_DEF = {
  id: 'ring',
  name: 'Velocity Ring',
  subtitle: 'Teststrecke · 2,2 km',
  description: 'Lange Start-Ziel-Gerade, überhöhte Steilkurve, Sprung ins Tal, zwei Haarnadeln, Schotter-Schikane und eine Kuppe.',
  start: { x: -95, z: 0, heading: 0 },
  startY: 0,
  startS: 95, // Start-/Ziellinie bei x = 0
  width: 12,
  kerbWidth: 1.1,
  shoulder: { width: 3, surface: 'grass' },
  embankmentSlope: 1.6,
  laps: 1,
  segments: [
    { type: 'straight', length: 400, y: 0 },
    { type: 'straight', length: 145, y: 1.5 },
    // Steilkurve (Rechts, 180°), mit Betonmauer außen
    {
      type: 'arc', radius: 115, angle: -180, bank: 18, width: 16, y: 9, kerbs: 0.8,
      shoulderL: { width: 2.5, surface: 'grass' }, shoulderR: { width: 4, surface: 'grass' },
      walls: [{ side: 'outer', type: 'wall', offset: 0.2 }],
      checkpoint: true,
    },
    // Sprungkuppe mit Rampe, danach Landehang (Neigung ≈ Flugbahn → weiche Landung)
    { type: 'straight', length: 70, y: 10.5, kicker: { at: 50, length: 18, height: 0.35 } },
    { type: 'straight', length: 18, y: 9.5 },
    { type: 'straight', length: 70, y: 2.6 },
    { type: 'straight', length: 40, y: 0.9 },
    { type: 'straightTo', axis: 'x', value: 110, y: 0.7, checkpoint: true },
    // Haarnadel links mit Kiesbett
    {
      type: 'arc', radius: 28, angle: 180, bank: 5, y: 1.5,
      shoulderR: gravelTrap(16), walls: [{ side: 'outer', type: 'tires', offset: 0.6 }],
    },
    { type: 'straight', length: 70, y: 2.5 },
    // Haarnadel rechts mit Kiesbett
    {
      type: 'arc', radius: 30, angle: -180, bank: 5, y: 3,
      shoulderL: gravelTrap(16), walls: [{ side: 'outer', type: 'tires', offset: 0.6 }],
      checkpoint: true,
    },
    { type: 'straight', length: 35, y: 2.6 },
    // Schikane hinein
    { type: 'arc', radius: 38, angle: 22, y: 2.4 },
    { type: 'arc', radius: 38, angle: -44, y: 2.2, shoulderL: gravelTrap(10) },
    { type: 'arc', radius: 38, angle: 22, y: 2.0 },
    // Schotterpassage
    { type: 'straight', length: 120, y: 1.2, surface: 'gravel', kerbs: 0, shoulderL: { width: 3, surface: 'gravel' }, shoulderR: { width: 3, surface: 'gravel' } },
    // Schikane zurück
    { type: 'arc', radius: 38, angle: -22, y: 1.0 },
    { type: 'arc', radius: 38, angle: 44, y: 0.8, shoulderR: gravelTrap(10) },
    { type: 'arc', radius: 38, angle: -22, y: 0.6 },
    { type: 'straightTo', axis: 'x', value: -95, y: 0.5, checkpoint: true },
    // Rechtskurve nach Norden
    {
      type: 'arc', radius: 55, angle: -90, bank: 6, y: 0.5,
      shoulderL: gravelTrap(18), walls: [{ side: 'outer', type: 'tires', offset: 0.6 }],
    },
    // Kuppe
    { type: 'straight', length: 118, y: 5 },
    { type: 'straightTo', axis: 'z', value: 55, y: 0.3, checkpoint: true },
    // letzte Rechtskurve auf die Start-Ziel-Gerade
    {
      type: 'arc', radius: 55, angle: -90, bank: 6, y: 0,
      shoulderL: gravelTrap(18), walls: [{ side: 'outer', type: 'tires', offset: 0.6 }],
    },
  ],
  // Medaillenzeiten je Fahrzeug (Sekunden), kalibriert mit dem Test-Fahrer
  // (Test-Fahrer: Arrow 76,3 s · Vortex 68,9 s · Pulse 72,6 s)
  medals: {
    arrow: { gold: 75.5, silver: 81, bronze: 90 },
    vortex: { gold: 68, silver: 73, bronze: 81 },
    pulse: { gold: 71.5, silver: 77, bronze: 85 },
  },
};

export const TRACKS = [RING_DEF];
