/**
 * Einfacher Test-Fahrer ("Autopilot"): folgt der Mittellinie per Pure-Pursuit
 * und plant die Geschwindigkeit aus Kurvenradius, Querneigung und Belag.
 * Wird für automatische Tests, zum Kalibrieren der Medaillenzeiten und als
 * Demo im Hauptmenü verwendet. Er bedient nur Gas, Bremse und Lenkung –
 * genau wie ein menschlicher Fahrer.
 */
import { Vector3 } from 'three';

const SURF_MU = { asphalt: 1.0, kerb: 0.92, gravel: 0.64, grass: 0.46 };

export class Autopilot {
  constructor(track, car, { aggression = 0.9 } = {}) {
    this.track = track;
    this.car = car;
    this.hint = undefined;
    const frames = track.frames;
    const N = frames.length;
    const ds = track.length / N;
    const mu = 0.5 * (car.def.wheels[0].tire.mu + car.def.wheels[2].tire.mu);
    const g = 9.81;
    // Krümmung aus Richtungsänderung über ±6 m
    const vmax = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = frames[(i - 3 + N) % N].T, b = frames[(i + 3) % N].T;
      const ang = Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z)));
      const k = ang / (6 * ds);
      const phi = Math.abs(frames[i].bank);
      const m = mu * (SURF_MU[frames[i].surface] ?? 1) * aggression;
      const aLat = g * (m + Math.tan(phi)) / Math.max(0.2, 1 - m * Math.tan(phi));
      vmax[i] = k > 1e-4 ? Math.sqrt(aLat / k) : 120;
    }
    // Bremspunkte rückwärts propagieren (zweimal um die Runde)
    const aBrake = g * mu * 0.82;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 2 * N - 1; j >= 0; j--) {
        const i = j % N, nx = (i + 1) % N;
        const lim = Math.sqrt(vmax[nx] * vmax[nx] + 2 * aBrake * ds);
        if (vmax[i] > lim) vmax[i] = lim;
      }
    }
    this.vmax = vmax;
    this._t = new Vector3();
  }

  control() {
    const car = this.car;
    const track = this.track;
    const pr = track.project(car.pos, this.hint);
    this.hint = pr.index;
    const v = Math.max(0, car.forwardSpeed);
    const N = track.frames.length;
    const ds = track.length / N;
    // Zielpunkt voraus
    const look = 7 + v * 0.42;
    const ti = (pr.index + Math.round(look / ds)) % N;
    const tp = track.frames[ti].p;
    const d = this._t.subVectors(tp, car.pos);
    const lx = d.dot(car.left), lz = d.dot(car.fwd);
    const alpha = Math.atan2(lx, Math.max(0.1, lz));
    const Ld = Math.hypot(lx, lz);
    const L = car.def.geometry.wheelbase;
    const delta = Math.atan(2 * L * Math.sin(alpha) / Math.max(Ld, 1));
    // Gierraten-Regler: Soll-Gierrate aus Pfadkrümmung, Abweichung wird gegengelenkt
    const yawRate = car.angVel.dot(car.up);
    const desiredYaw = v * 2 * Math.sin(alpha) / Math.max(Ld, 1);
    const yawErr = yawRate - desiredYaw;
    const beta = car.bodySlipAngle;
    // Gegenlenken: Vorderräder Richtung Bewegungsrichtung (β > 0 = Auto rutscht nach links)
    let steerAngle = delta - yawErr * 0.12 + beta * 0.5;
    let steer = steerAngle / Math.max(0.03, car.maxSteerNow || 0.5);
    steer = Math.max(-1, Math.min(1, steer));
    this.unstable = Math.abs(beta) > 0.07 || Math.abs(yawErr) > 0.15;

    // Geschwindigkeit: Minimum über die nächsten Meter
    let vt = 200;
    for (let k = 1; k <= 3; k++) vt = Math.min(vt, this.vmax[(pr.index + k) % N]);
    let throttle = 0, brake = 0;
    if (v < vt - 0.8) throttle = 1;
    else if (v > vt + 1.5) brake = Math.min(1, (v - vt) * 0.25);
    else throttle = 0.35;
    // Instabil (Übersteuern): Gas weg
    if (this.unstable) throttle = Math.min(throttle, 0.2);
    // nicht zu weit von der Strecke abkommen
    if (Math.abs(pr.lateral) > track.frames[pr.index].hw + 2) throttle = Math.min(throttle, 0.5);
    // In der Luft: Lenkung gerade, nicht bremsen; kurz nach der Landung sanft bleiben
    if (car.wheelsOnGround === 0) { this.landTimer = 0.4; steer = 0; brake = 0; throttle = Math.min(throttle, 0.6); }
    else if (this.landTimer > 0) {
      this.landTimer -= 1 / 120;
      brake = Math.min(brake, 0.3);
      steer = Math.max(-0.5, Math.min(0.5, steer));
    }
    return { throttle, brake, steer, handbrake: 0 };
  }
}
