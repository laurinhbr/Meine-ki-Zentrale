/**
 * Kameras: Verfolger (nah/weit), Motorhaube und Cockpit.
 */
import { PerspectiveCamera, Vector3, Quaternion, MathUtils } from 'three';

export const CAMERA_MODES = [
  { id: 'chase', label: 'Verfolger' },
  { id: 'far', label: 'Verfolger weit' },
  { id: 'hood', label: 'Motorhaube' },
  { id: 'cockpit', label: 'Cockpit' },
];

const FLIP = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);

export class CameraRig {
  constructor(aspect) {
    this.camera = new PerspectiveCamera(60, aspect, 0.05, 6000);
    this.mode = 'chase';
    this.pos = new Vector3();
    this.look = new Vector3();
    this.yaw = 0;
    this.initialized = false;
    this.shakeAmp = 0;
    this.head = new Vector3();
    this._fwd = new Vector3();
    this._up = new Vector3();
    this._dir = new Vector3();
    this._desired = new Vector3();
    this._tmp = new Vector3();
    this._q = new Quaternion();
    this.groundHeight = null; // (x, z, y) => Bodenhöhe oder null
  }

  setMode(mode) {
    this.mode = mode;
    this.initialized = false;
  }

  cycle() {
    const i = CAMERA_MODES.findIndex((m) => m.id === this.mode);
    this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length].id);
    return CAMERA_MODES.find((m) => m.id === this.mode);
  }

  shake(strength) { this.shakeAmp = Math.min(0.35, this.shakeAmp + strength); }

  reset() { this.initialized = false; }

  /**
   * view: CarView (interpoliertes Modell), car: Physik-Fahrzeug, dt: Bildzeit.
   */
  update(view, car, dt) {
    const cam = this.camera;
    const g = view.group;
    const carPos = g.position;
    const carQ = g.quaternion;
    const fwd = this._fwd.set(0, 0, 1).applyQuaternion(carQ);
    const up = this._up.set(0, 1, 0).applyQuaternion(carQ);
    const speed = car.speed;
    const inside = this.mode === 'hood' || this.mode === 'cockpit';
    view.setCockpit(this.mode === 'cockpit');

    if (inside) {
      const local = this.mode === 'hood' ? view.hoodCam : view.eye;
      // Kopfbewegung durch Beschleunigung (Cockpit)
      if (this.mode === 'cockpit') {
        const gf = car.gForceSmooth;
        this._tmp.set(-gf.x * 0.02, (gf.y - 1) * -0.01, -gf.z * 0.025);
        this.head.lerp(this._tmp, 1 - Math.exp(-dt * 8));
      } else this.head.set(0, 0, 0);
      this._desired.copy(local).add(this.head).applyQuaternion(carQ).add(carPos);
      cam.position.copy(this._desired);
      cam.quaternion.copy(carQ).multiply(FLIP);
      const fov = this.mode === 'cockpit' ? 68 + Math.min(8, speed * 0.06) : 64 + Math.min(10, speed * 0.08);
      this.setFov(fov, dt);
      this.initialized = false;
    } else {
      const far = this.mode === 'far';
      // Blickrichtung: Fahrzeugrichtung, beim Driften teils Bewegungsrichtung
      const fx = fwd.x, fz = fwd.z;
      let yawTarget = Math.atan2(fx, fz);
      if (speed > 4 && car.forwardSpeed > 0) {
        const vy = Math.atan2(car.vel.x, car.vel.z);
        let d = vy - yawTarget;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yawTarget += d * 0.35 * Math.min(1, (speed - 4) / 10);
      }
      if (!this.initialized) this.yaw = yawTarget;
      let dy = yawTarget - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * (1 - Math.exp(-dt * (far ? 3.5 : 4.5)));
      const dist = (far ? 9.0 : 5.6) + Math.min(far ? 3 : 1.8, speed * 0.03);
      const height = (far ? 3.2 : 1.85) + Math.min(0.6, speed * 0.006);
      const dir = this._dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this._desired.copy(carPos).addScaledVector(dir, -dist);
      this._desired.y = carPos.y + height;
      if (!this.initialized) {
        this.pos.copy(this._desired);
        this.initialized = true;
      } else {
        const kXZ = 1 - Math.exp(-dt * 12);
        const kY = 1 - Math.exp(-dt * 6);
        this.pos.x += (this._desired.x - this.pos.x) * kXZ;
        this.pos.z += (this._desired.z - this.pos.z) * kXZ;
        this.pos.y += (this._desired.y - this.pos.y) * kY;
      }
      // Nicht unter den Boden
      if (this.groundHeight) {
        const gh = this.groundHeight(this.pos.x, this.pos.z, this.pos.y + 20);
        if (gh !== null && this.pos.y < gh + 0.7) this.pos.y = gh + 0.7;
      }
      cam.position.copy(this.pos);
      this.look.copy(carPos).addScaledVector(dir, far ? 2.5 : 3.0);
      this.look.y = carPos.y + (far ? 0.9 : 0.75);
      cam.lookAt(this.look);
      this.setFov((far ? 55 : 60) + Math.min(14, speed * 0.12), dt);
    }
    // Erschütterungen
    if (this.shakeAmp > 0.001) {
      const a = this.shakeAmp * (inside ? 0.25 : 1);
      cam.position.x += (Math.random() - 0.5) * a;
      cam.position.y += (Math.random() - 0.5) * a;
      cam.position.z += (Math.random() - 0.5) * a;
      this.shakeAmp *= Math.exp(-dt * 9);
    }
    // leichte Vibration bei hohem Tempo
    if (!inside && speed > 40) {
      const v = (speed - 40) * 0.00025;
      cam.position.y += (Math.random() - 0.5) * v;
    }
  }

  setFov(target, dt) {
    const cam = this.camera;
    cam.fov += (target - cam.fov) * (1 - Math.exp(-dt * 4));
    cam.updateProjectionMatrix();
  }

  setAspect(a) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }
}

export { MathUtils };
