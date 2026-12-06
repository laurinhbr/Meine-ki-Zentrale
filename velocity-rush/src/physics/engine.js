/**
 * Verbrennungsmotor mit Drehmomentkurve, Motorbremse, Drehzahlbegrenzer
 * und (optional) Turbolader-Ansprechverhalten.
 */
export class Engine {
  /**
   * @param {object} d
   * @param {Array<[number, number]>} d.torqueCurve  [Drehzahl, Nm] bei Vollgas
   * @param {number} d.idleRpm
   * @param {number} d.redlineRpm   Beginn des roten Bereichs (Anzeige)
   * @param {number} d.limiterRpm   Drehzahlbegrenzer
   * @param {number} d.inertia      Trägheitsmoment Motor + Schwungrad (kg·m²)
   * @param {number} d.frictionTorque     Grundreibmoment (Nm)
   * @param {number} d.frictionPerRpm     zusätzliches Reibmoment pro U/min
   * @param {number} [d.turbo]      0 = Saugmotor, sonst Anteil des Drehmoments durch Ladedruck
   * @param {number} [d.spoolTime]  Zeitkonstante des Turbos (s)
   */
  constructor(d) {
    this.def = d;
    this.curve = d.torqueCurve;
    this.idleRpm = d.idleRpm;
    this.redlineRpm = d.redlineRpm;
    this.limiterRpm = d.limiterRpm;
    this.inertia = d.inertia;
    this.turbo = d.turbo ?? 0;
    this.spoolTime = d.spoolTime ?? 0.5;
    this.rpm = d.idleRpm;
    this.boost = 0;
    this.limiterCut = false;
    this.limiterTimer = 0;
    this.throttle = 0;
    this.load = 0; // für den Sound: tatsächlich abgegebenes Moment / maximales
    this.peakTorque = Math.max(...d.torqueCurve.map((p) => p[1]));
    let pk = 0, pkRpm = 0;
    for (let r = d.idleRpm; r <= d.limiterRpm; r += 25) {
      const p = this.maxTorque(r) * r * Math.PI / 30;
      if (p > pk) { pk = p; pkRpm = r; }
    }
    this.peakPower = pk;
    this.peakPowerRpm = pkRpm;
  }

  /** Volllast-Drehmoment bei gegebener Drehzahl (Catmull-Rom-interpoliert). */
  maxTorque(rpm) {
    const c = this.curve;
    if (rpm <= c[0][0]) return c[0][1] * Math.max(0, rpm / c[0][0]);
    if (rpm >= c[c.length - 1][0]) {
      // jenseits des letzten Stützpunkts schnell abfallend
      const [r1, t1] = c[c.length - 1];
      return Math.max(0, t1 * (1 - (rpm - r1) / 1500));
    }
    let i = 0;
    while (i < c.length - 2 && rpm > c[i + 1][0]) i++;
    const p0 = c[Math.max(0, i - 1)][1];
    const p1 = c[i][1];
    const p2 = c[i + 1][1];
    const p3 = c[Math.min(c.length - 1, i + 2)][1];
    const t = (rpm - c[i][0]) / (c[i + 1][0] - c[i][0]);
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  /** Reibmoment / Motorbremse (positiver Wert, wirkt bremsend). */
  frictionTorque(rpm) {
    return this.def.frictionTorque + this.def.frictionPerRpm * rpm;
  }

  /** Drehzahlbegrenzer: kurze Zündunterbrechung (ca. 50 ms), dann wieder frei. */
  updateLimiter(dt) {
    if (this.limiterTimer > 0) {
      this.limiterTimer -= dt;
      this.limiterCut = this.limiterTimer > 0;
    } else if (this.rpm >= this.limiterRpm) {
      this.limiterTimer = 0.05;
      this.limiterCut = true;
    } else {
      this.limiterCut = false;
    }
  }

  /** Turbo-Ladedruck nachführen. */
  updateBoost(dt, throttle) {
    if (this.turbo <= 0) { this.boost = 1; return; }
    // Ladedruck baut sich erst ab ~2000 U/min und mit Gas auf
    const rpmFactor = clamp((this.rpm - 1800) / 1700, 0, 1);
    const target = throttle * rpmFactor;
    const rate = target > this.boost ? 1 / this.spoolTime : 3.0;
    this.boost += (target - this.boost) * Math.min(1, dt * rate);
  }

  /**
   * Netto-Motormoment an der Kurbelwelle.
   * Berücksichtigt Gaspedal, Ladedruck, Motorbremse und Begrenzer.
   */
  torque(rpm, throttle) {
    const thr = this.limiterCut ? 0 : throttle;
    const boostFactor = this.turbo > 0 ? (1 - this.turbo) + this.turbo * this.boost : 1;
    const drive = thr * this.maxTorque(rpm) * boostFactor;
    const friction = (1 - thr) * this.frictionTorque(rpm);
    return drive - friction;
  }
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
