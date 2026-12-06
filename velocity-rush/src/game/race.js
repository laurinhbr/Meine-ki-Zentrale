/**
 * Zeitrennen: Countdown, Checkpoints, Runden, Ziel, Zwischenzeiten.
 */
import { Quaternion, Vector3, Matrix4 } from 'three';

export class TimeTrial {
  constructor(track, { laps = 1 } = {}) {
    this.track = track;
    this.laps = laps;
    const L = track.length;
    // Fortschritt (in m ab Startlinie) für jeden Checkpoint
    this.cpDist = track.checkpoints.map((cp) => wrap(cp.s - track.def.startS, L));
    this.listeners = {};
    this.reset();
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, data) { for (const fn of this.listeners[ev] || []) fn(data); }

  reset() {
    this.state = 'countdown';
    this.countdown = 3.0;
    this.time = 0;
    this.distance = -8; // Auto steht 8 m hinter der Linie
    this.cpIndex = 0;   // nächster Checkpoint (über alle Runden fortlaufend)
    this.lap = 1;
    this.splits = [];
    this.lastCheckpoint = null;
    this.hint = undefined;
    this.prevS = null;
    this.respawns = 0;
  }

  get totalCheckpoints() { return this.cpDist.length * this.laps; }

  /** Startposition (hinter der Linie) als Position + Quaternion. */
  startPose(car) {
    return this.poseAt(this.track.def.startS - 8, car);
  }

  poseAt(s, car) {
    const f = this.track.frameAt(s);
    const pos = f.p.clone().addScaledVector(f.N, car.def.geometry.cgHeight + 0.08);
    const m = new Matrix4().makeBasis(f.L, f.N, f.T);
    const quat = new Quaternion().setFromRotationMatrix(m);
    return { pos, quat };
  }

  /** Zurücksetzen an den letzten Checkpoint (Uhr läuft weiter). */
  respawnPose(car) {
    this.respawns++;
    if (!this.lastCheckpoint) {
      this.distance = -8;
      this.prevS = null;
      return this.startPose(car);
    }
    const cp = this.lastCheckpoint;
    this.distance = cp.distance;
    this.prevS = null;
    this.hint = undefined;
    return this.poseAt(cp.s, car);
  }

  update(dt, car) {
    if (this.state === 'countdown') {
      car.hold = true;
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after > 0) this.emit('count', after);
      if (this.countdown <= 0) {
        this.state = 'running';
        car.hold = false;
        this.emit('go');
      }
      this.track_(car);
      return;
    }
    if (this.state !== 'running') return;
    this.time += dt;
    this.track_(car);

    const L = this.track.length;
    while (this.cpIndex < this.totalCheckpoints) {
      const lapOff = Math.floor(this.cpIndex / this.cpDist.length) * L;
      const target = lapOff + this.cpDist[this.cpIndex % this.cpDist.length];
      if (this.distance < target) break;
      const cp = this.track.checkpoints[this.cpIndex % this.cpDist.length];
      this.lastCheckpoint = { s: cp.s, distance: target };
      this.splits.push(this.time);
      this.emit('checkpoint', { index: this.cpIndex, time: this.time });
      this.cpIndex++;
    }
    const finishDist = L * this.lap;
    if (this.distance >= finishDist && this.cpIndex >= this.cpDist.length * this.lap) {
      if (this.lap >= this.laps) {
        this.state = 'finished';
        this.emit('finish', { time: this.time, splits: this.splits.slice() });
      } else {
        this.lap++;
        this.lastCheckpoint = { s: this.track.def.startS, distance: finishDist };
        this.emit('lap', { lap: this.lap, time: this.time });
      }
    }
  }

  /** Fortschritt entlang der Strecke verfolgen (Sprünge/Abkürzungen zählen nicht). */
  track_(car) {
    const pr = this.track.project(car.pos, this.hint);
    this.hint = pr.index;
    this.lateral = pr.lateral;
    if (this.prevS !== null) {
      const d = wrapSigned(pr.s - this.prevS, this.track.length);
      if (Math.abs(d) < 25) this.distance += d;
    }
    this.prevS = pr.s;
    this.progressS = pr.s;
  }
}

function wrap(x, L) { return ((x % L) + L) % L; }
function wrapSigned(d, L) {
  d = wrap(d, L);
  return d > L / 2 ? d - L : d;
}
