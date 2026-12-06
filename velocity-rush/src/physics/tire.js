/**
 * Reifenmodell nach dem vereinfachten Pacejka-Prinzip ("Magic Formula").
 *
 *   y(x) = sin( C * atan( B*x - E*(B*x - atan(B*x)) ) )
 *
 * Die Kurve ist so normiert, dass das Kraftmaximum (y = 1) genau beim
 * normierten Schlupf x = 1 liegt. Längs- und Querschlupf werden über die
 * "Similarity"-Methode kombiniert: Beide Schlupfwerte werden auf ihren
 * jeweiligen Spitzenschlupf normiert, ergeben gemeinsam einen Gesamtschlupf
 * und teilen sich die verfügbare Haftung (Kammscher Kreis).
 *
 * Abhängigkeiten der Haftung:
 *  - Radlast   (Lastempfindlichkeit: mehr Last -> geringerer Reibwert)
 *  - Gleitgeschwindigkeit (schnelles Rutschen -> weniger Reibung)
 *  - Straßenbelag (Reibwert, Spitzenschlupf, Kurvenform)
 */

const curveCache = new Map();

/** Liefert eine normierte Magic-Formula-Kurve für Formfaktoren C und E. */
export function getMagicCurve(C, E) {
  const key = `${C.toFixed(3)}|${E.toFixed(3)}`;
  let curve = curveCache.get(key);
  if (curve) return curve;
  // B so bestimmen, dass das Maximum bei x = 1 liegt:
  //   B - E*(B - atan(B)) = tan(pi / (2C))
  const target = Math.tan(Math.PI / (2 * C));
  let lo = 1e-3, hi = 500;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const f = mid - E * (mid - Math.atan(mid)) - target;
    if (f > 0) hi = mid; else lo = mid;
  }
  const B = 0.5 * (lo + hi);
  curve = {
    B, C, E,
    slope0: B * C, // Steigung im Ursprung (Schräglaufsteifigkeit, normiert)
    eval(x) {
      const bx = B * x;
      return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
    },
  };
  curveCache.set(key, curve);
  return curve;
}

/** Untergrenzen für Schlupf-Nenner bei sehr kleinen Geschwindigkeiten (m/s). */
const V_FLOOR_LONG = 1.2;
const V_FLOOR_LAT = 1.0;

export class Tire {
  /**
   * @param {object} p
   * @param {number} p.mu               Spitzenreibwert auf Asphalt
   * @param {number} p.peakSlipAngle    Schräglaufwinkel der Maximalkraft (rad)
   * @param {number} p.peakSlipRatio    Längsschlupf der Maximalkraft
   * @param {number} p.nominalLoad      Nennlast (N) für die Lastempfindlichkeit
   * @param {number} [p.loadSensitivity] Reibwertabnahme pro Nennlast-Überschreitung
   * @param {number} [p.speedSensitivity] Reibwertverlust bei schnellem Gleiten
   * @param {number} [p.shapeC]         Pacejka-C auf Asphalt
   */
  constructor(p) {
    this.mu = p.mu;
    this.peakSlipAngle = p.peakSlipAngle;
    this.peakSlipRatio = p.peakSlipRatio;
    this.nominalLoad = p.nominalLoad;
    this.loadSensitivity = p.loadSensitivity ?? 0.12;
    this.speedSensitivity = p.speedSensitivity ?? 0.12;
    this.shapeC = p.shapeC ?? 1.45;
    this.shapeE = p.shapeE ?? 0.2;
  }

  /**
   * Berechnet die Reifenkräfte im Kontaktkoordinatensystem.
   * @param {number} Fz     Radlast (N)
   * @param {number} vx     Geschwindigkeit des Kontaktpunkts in Radrichtung (m/s)
   * @param {number} vy     Geschwindigkeit quer zur Radrichtung (m/s, + = links)
   * @param {number} omega  Raddrehzahl (rad/s)
   * @param {number} radius Rollradius (m)
   * @param {object} surface Belag aus SURFACES
   * @param {object} out    Ergebnisobjekt (wird befüllt)
   */
  compute(Fz, vx, vy, omega, radius, surface, out) {
    if (Fz <= 0) {
      out.Fx = 0; out.Fy = 0; out.dFxdOmega = 0;
      out.slipRatio = 0; out.slipAngle = 0; out.combinedSlip = 0; out.mu = 0;
      return out;
    }
    const vxAbs = Math.abs(vx);
    const wheelSpeed = omega * radius;
    const denomX = Math.max(vxAbs, V_FLOOR_LONG);
    const kappa = (wheelSpeed - vx) / denomX;
    const tanAlpha = vy / Math.max(vxAbs, V_FLOOR_LAT);

    // --- Reibwert: Belag, Radlast, Gleitgeschwindigkeit ---
    const loadRatio = Fz / this.nominalLoad;
    let mu = this.mu * surface.mu;
    mu *= clamp(1 - this.loadSensitivity * (loadRatio - 1), 0.62, 1.22);
    const slideSpeed = Math.hypot(vy, wheelSpeed - vx);
    mu *= 1 - this.speedSensitivity * (slideSpeed / (slideSpeed + 12));

    // --- Spitzenschlupf (steigt leicht mit der Last und auf losem Grund) ---
    const peakScale = surface.peakSlipScale * (0.85 + 0.15 * Math.min(loadRatio, 2.2));
    const kPeak = this.peakSlipRatio * peakScale;
    const aPeak = Math.tan(this.peakSlipAngle * peakScale);

    const curve = surface.id === 'asphalt' || surface.id === 'kerb'
      ? getMagicCurve(this.shapeC, this.shapeE)
      : getMagicCurve(surface.shapeC, surface.shapeE);

    const D = mu * Fz;
    const sx = kappa / kPeak;
    const sy = tanAlpha / aPeak;
    const s = Math.hypot(sx, sy);

    let Fx, Fy, dFxds;
    if (s < 1e-6) {
      Fx = D * curve.slope0 * sx;
      Fy = -D * curve.slope0 * sy;
      dFxds = D * curve.slope0;
    } else {
      const y = curve.eval(s);
      const f = D * y / s;
      Fx = f * sx;
      Fy = -f * sy;
      // Ableitung dFx/dsx (numerisch, für die implizite Radintegration)
      const ds = 1e-4;
      const sx2 = sx + ds;
      const s2 = Math.hypot(sx2, sy);
      const Fx2 = D * curve.eval(s2) / s2 * sx2;
      dFxds = (Fx2 - Fx) / ds;
    }

    out.Fx = Fx;
    out.Fy = Fy;
    // dFx/domega = dFx/dsx * dsx/dkappa * dkappa/domega
    out.dFxdOmega = dFxds / kPeak * radius / denomX;
    out.slipRatio = kappa;
    out.slipAngle = Math.atan(tanAlpha);
    out.combinedSlip = s;
    out.mu = mu;
    return out;
  }
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
