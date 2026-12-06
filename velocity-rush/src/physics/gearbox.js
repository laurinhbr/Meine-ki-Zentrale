/**
 * Automatikgetriebe mit Schaltlogik, Schaltzeit (Zugkraftunterbrechung)
 * und automatischem Rückwärtsgang.
 *
 * Gangnummern: -1 = Rückwärts, 0 = Leerlauf, 1..n = Vorwärtsgänge
 */
export class Gearbox {
  /**
   * @param {object} d
   * @param {number[]} d.ratios      Übersetzungen der Vorwärtsgänge
   * @param {number} d.reverseRatio
   * @param {number} d.finalDrive    Achsübersetzung
   * @param {number} d.efficiency    Wirkungsgrad des Antriebsstrangs
   * @param {number} d.shiftTime     Dauer eines Schaltvorgangs (s)
   * @param {number} d.upshiftRpm    Hochschalt-Drehzahl
   * @param {number} d.downshiftRpm  Rückschalt-Drehzahl bei wenig Gas
   */
  constructor(d) {
    this.def = d;
    this.ratios = d.ratios;
    this.gear = 1;
    this.targetGear = 1;
    this.shiftTimer = 0;
    this.holdTimer = 0; // Mindestzeit zwischen zwei Schaltvorgängen
    this.reverseTimer = 0;
  }

  get numGears() { return this.ratios.length; }

  get isShifting() { return this.shiftTimer > 0; }

  /** Gesamtübersetzung (inkl. Achsantrieb) des aktuellen Gangs, mit Vorzeichen. */
  ratioOf(gear) {
    if (gear === 0) return 0;
    if (gear < 0) return -this.def.reverseRatio * this.def.finalDrive;
    return this.ratios[gear - 1] * this.def.finalDrive;
  }

  get totalRatio() { return this.ratioOf(this.gear); }

  startShift(newGear) {
    if (newGear === this.gear) return;
    this.targetGear = newGear;
    this.shiftTimer = this.def.shiftTime;
    // nach dem Hochschalten länger warten, bevor wieder zurückgeschaltet wird
    this.holdTimer = this.def.shiftTime + (newGear > this.gear ? 0.9 : 0.4);
  }

  /**
   * Schaltlogik, einmal pro Physikschritt aufgerufen.
   * @param {number} dt
   * @param {object} s Zustand: rpm, throttle, brake, speed (vorwärts, m/s), airborne, wheelSpin
   */
  update(dt, s) {
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= this.def.shiftTime * 0.5 && this.gear !== this.targetGear) {
        this.gear = this.targetGear; // Gang ist in der Mitte des Schaltvorgangs eingelegt
      }
      if (this.shiftTimer <= 0) this.shiftTimer = 0;
      return;
    }
    if (this.holdTimer > 0) this.holdTimer -= dt;

    // --- Fahrtrichtungswechsel (Bremse im Stand = rückwärts) ---
    const slow = Math.abs(s.speed) < 0.9;
    if (this.gear >= 0) {
      if (slow && s.brakeInput > 0.3 && s.throttleInput < 0.05) {
        this.reverseTimer += dt;
        if (this.reverseTimer > 0.35) { this.startShift(-1); this.reverseTimer = 0; }
      } else this.reverseTimer = 0;
      if (this.gear === 0) this.startShift(1);
    } else {
      if (slow && s.throttleInput > 0.3 && s.brakeInput < 0.05) {
        this.reverseTimer += dt;
        if (this.reverseTimer > 0.2) { this.startShift(1); this.reverseTimer = 0; }
      } else this.reverseTimer = 0;
      return;
    }

    if (this.holdTimer > 0 || s.airborne) return;

    // --- Automatisches Hoch-/Runterschalten ---
    const g = this.gear;
    if (g >= 1) {
      if (s.rpm > this.def.upshiftRpm && g < this.numGears && s.throttle > 0.1) {
        this.startShift(g + 1);
        return;
      }
      // Rückschaltdrehzahl hängt vom Gaspedal ab (Kickdown)
      const down = this.def.downshiftRpm + s.throttle * (this.def.kickdownRpm - this.def.downshiftRpm);
      if (g > 1 && s.rpm < down) {
        const rpmAfter = s.rpm * this.ratios[g - 2] / this.ratios[g - 1];
        // Hysterese: nur zurückschalten, wenn der kleinere Gang deutlich unter der Hochschaltdrehzahl bleibt
        if (rpmAfter < this.def.upshiftRpm * 0.82 && !s.wheelSpin) this.startShift(g - 1);
      }
    }
  }
}
