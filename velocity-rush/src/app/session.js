/**
 * Eine Fahrt: Physikwelt, 3D-Szene, Fahrzeug, Kamera, Zeitnahme.
 *
 * Die Physik läuft mit festen 120 Schritten pro Sekunde. Gezeichnet wird so oft
 * der Bildschirm kann; dazwischen wird die Fahrzeuglage interpoliert, damit die
 * Bewegung auch bei 60 oder 144 Hz flüssig aussieht.
 */
import { Scene, Vector3, Quaternion, Matrix4 } from 'three';
import { PhysicsWorld } from '../physics/world.js';
import { Vehicle } from '../physics/vehicle.js';
import { getVehicleDef } from '../vehicles/presets.js';
import { buildTrack } from '../track/trackBuilder.js';
import { addTrackToPhysics } from '../track/trackPhysics.js';
import { TRACKS } from '../track/tracks.js';
import { PROVING_GROUND, buildProvingGround, addProvingGroundPhysics, createProvingGroundView, resetCones } from '../track/provingGround.js';
import { TimeTrial } from '../game/race.js';
import { createCarModel } from '../render/carModel.js';
import { createTrackView, createGround, addTrees, addHills, rng } from '../render/trackView.js';
import { makeSky, SunLight, applyFog, makeOutdoorEnv } from '../render/environment.js';
import { CameraRig, CAMERA_MODES } from '../render/cameraRig.js';
import { formatTime, medalFor, MEDAL_NAMES } from '../ui/hud.js';
import * as store from './storage.js';

const DOWN = { x: 0, y: -1, z: 0 };
let trackCache = new Map();

export function getTrack(id) {
  if (!trackCache.has(id)) {
    const def = TRACKS.find((t) => t.id === id);
    trackCache.set(id, buildTrack(structuredClone(def)));
  }
  return trackCache.get(id);
}

export class Session {
  constructor(app, { mode, carId }) {
    this.app = app;
    this.mode = mode; // Strecken-ID oder 'proving'
    this.carId = carId;
    this.def = getVehicleDef(carId);
    this.paused = false;
    this.acc = 0;
    this.finished = null;
    this.impactCooldown = 0;
    this.stuckTimer = 0;
    this.build();
  }

  build() {
    const app = this.app;
    const R = app.R;
    const renderer = app.renderer;
    this.physics = new PhysicsWorld(R, 120);
    this.scene = new Scene();
    this.scene.add(makeSky());
    applyFog(this.scene, 300, 1700);
    this.scene.environment = app.outdoorEnv || (app.outdoorEnv = makeOutdoorEnv(renderer));
    this.sun = new SunLight(this.scene, app.settings.quality);
    const mats = app.trackMaterials;
    this.scene.add(createGround(mats));

    if (this.mode === 'proving') {
      this.pg = buildProvingGround();
      this.pgPhysics = addProvingGroundPhysics(this.physics, this.pg);
      this.pgView = createProvingGroundView(this.pg, mats);
      this.scene.add(this.pgView.root);
      // Landschaft
      const rand = rng(5);
      const trees = [];
      while (trees.length < 260) {
        const x = -700 + rand() * 1400, z = -1300 + rand() * 1700;
        const inPad = x > -200 && x < 340 && z > -160 && z < 160;
        const inRun = Math.abs(x) < 40 && z < -100;
        if (inPad || inRun) continue;
        if (Math.sin(x * 0.02) * Math.cos(z * 0.015) < 0.05 && rand() > 0.3) continue;
        trees.push({ x, z, s: 0.8 + rand() * 0.6, k: rand() });
      }
      addTrees(this.scene, trees, mats);
      addHills(this.scene, { minX: -300, maxX: 300, minZ: -900, maxZ: 300 }, mats);
      this.trackDef = PROVING_GROUND;
    } else {
      this.track = getTrack(this.mode);
      this.trackDef = this.track.def;
      addTrackToPhysics(this.physics, this.track);
      const tv = createTrackView(this.track, renderer, mats);
      this.scene.add(tv.root);
      this.race = new TimeTrial(this.track, { laps: this.trackDef.laps || 1 });
      this.bindRace();
    }

    // Fahrzeug
    this.car = new Vehicle(this.physics, this.def);
    this.car.settings.abs = app.settings.abs;
    this.car.settings.tcs = app.settings.tcs;
    this.physics.addVehicle(this.car);
    this.view = createCarModel(this.def);
    this.scene.add(this.view.group);

    // Geist (bisher beste Runde)
    this.ghostData = null;
    if (this.race) {
      const g = store.load(`ghost:${this.mode}:${this.carId}`, null);
      if (g && g.samples && g.samples.length > 10) {
        this.ghostData = g;
        this.ghostView = createCarModel(this.def, { ghost: true, interior: false });
        this.ghostView.group.visible = false;
        this.scene.add(this.ghostView.group);
      }
    }
    this.record = [];

    // Kamera
    this.rig = new CameraRig(app.aspect);
    this.rig.setMode(app.settings.camera || 'chase');
    this.rig.groundHeight = (x, z, y) => {
      const hit = this.physics.castWheelRay({ x, y, z }, DOWN, 80, this.car.body);
      return hit ? y - hit.timeOfImpact : null;
    };

    this.physics.onImpact = (force, h1, h2) => this.onImpact(force);
    this.app.audio.setEngine(this.def);
    this.best = store.load(`best:${this.mode}:${this.carId}`, null);
    this.setupHud();
    this.restart(true);
  }

  bindRace() {
    const r = this.race;
    const audio = this.app.audio, hud = this.app.hud;
    r.on('count', (n) => { hud.setCountdown(String(n)); audio.beep(660, 0.14); });
    r.on('go', () => {
      hud.setCountdown('LOS!');
      audio.beep(1320, 0.3, 0.3);
      setTimeout(() => { if (this.race.state === 'running') hud.setCountdown(''); }, 700);
    });
    r.on('checkpoint', (e) => {
      const bestSplit = this.best && this.best.splits ? this.best.splits[e.index] : null;
      const d = bestSplit != null ? e.time - bestSplit : null;
      hud.showDelta(d);
      hud.setCheckpoints(e.index + 1, r.totalCheckpoints);
      audio.chime(d == null || d <= 0);
    });
    r.on('finish', (e) => this.onFinish(e));
  }

  setupHud() {
    const hud = this.app.hud;
    hud.setCountdown('');
    hud.showDelta(null);
    hud.setTelemetry(this.app.settings.telemetry);
    const d = this.def;
    if (this.race) {
      const medals = this.trackDef.medals?.[this.carId];
      const best = this.best ? formatTime(this.best.time) : '–';
      hud.setInfo(`<b>${this.trackDef.name}</b> · ${d.name}<br>Bestzeit: ${best}` +
        (medals ? `<div id="medalTargets"><span><i class="medal gold"></i> ${formatTime(medals.gold)}</span><span><i class="medal silver"></i> ${formatTime(medals.silver)}</span><span><i class="medal bronze"></i> ${formatTime(medals.bronze)}</span></div>` : ''));
      hud.setTimerVisible(true);
      hud.setCheckpoints(0, this.race.totalCheckpoints);
      hud.setMeasure(null);
    } else {
      hud.setInfo(`<b>Testgelände</b> · ${d.name}<br><span style="color:#9aa3b2">Kreisbahn · Slalom · Bremszone · Rampen · Bodenwellen · Schotter</span>`);
      hud.setTimerVisible(false);
      this.measure = { state: 'idle', t: 0, bestAccel: null, brakeStart: null, lastBrake: null, lastAccel: null };
      hud.setMeasure('Messung: aus dem Stand Vollgas → 0–100 km/h · ab 100 km/h voll bremsen → Bremsweg');
    }
  }

  // ------------------------------------------------------------------ Steuerung
  restart(first = false) {
    const car = this.car;
    this.finished = null;
    this.app.ui.hideFinish();
    this.app.input.enabled = true;
    let pose;
    if (this.race) {
      this.race.reset();
      if (!first) this.race.countdown = 1.5;
      pose = this.race.startPose(car);
      this.app.hud.setCheckpoints(0, this.race.totalCheckpoints);
      this.app.hud.setTimer(0);
      this.app.hud.showDelta(null);
      this.record = [];
      this.recordAcc = 0;
    } else {
      const s = PROVING_GROUND.spawn;
      pose = { pos: new Vector3(s.x, this.def.geometry.cgHeight + 0.1, s.z), quat: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s.yaw) };
      if (!first && this.pgPhysics) resetCones(this.pgPhysics);
    }
    car.reset(pose.pos, pose.quat);
    car.gearbox.gear = 1;
    this.app.input.steer = 0;
    this.rig.reset();
    this.acc = 0;
  }

  respawn() {
    if (!this.race) { this.restart(); return; }
    if (this.race.state === 'countdown' || this.race.state === 'finished') return;
    const pose = this.race.respawnPose(this.car);
    this.car.reset(pose.pos, pose.quat);
    this.car.gearbox.gear = 1;
    this.rig.reset();
    this.app.hud.toast('Zurück zum Checkpoint', 1.2);
  }

  handleKeys(pressed) {
    if (pressed.has('KeyR') || pressed.has('Delete')) this.restart();
    if (pressed.has('Enter') || pressed.has('Backspace')) this.respawn();
    if (pressed.has('KeyC')) {
      const m = this.rig.cycle();
      this.app.settings.camera = m.id;
      this.app.saveSettings();
      this.app.hud.toast(`Kamera: ${m.label}`, 1.1);
    }
    if (pressed.has('KeyT')) {
      this.app.settings.telemetry = !this.app.settings.telemetry;
      this.app.saveSettings();
      this.app.hud.setTelemetry(this.app.settings.telemetry);
    }
    if (pressed.has('KeyM')) {
      const muted = this.app.audio.toggleMute();
      this.app.hud.toast(muted ? 'Ton aus' : 'Ton an', 1);
    }
  }

  onImpact(force) {
    const rel = force / (this.car.mass * 9.81);
    if (rel < 6 || this.impactCooldown > 0) return;
    this.impactCooldown = 0.12;
    const s = Math.min(1, (rel - 6) / 40);
    this.app.audio.impact(0.15 + s);
    this.rig.shake(0.05 + s * 0.25);
  }

  onFinish(e) {
    const time = e.time;
    const medals = this.trackDef.medals?.[this.carId];
    const medal = medalFor(time, medals);
    const prev = this.best;
    const isPb = !prev || time < prev.time;
    if (isPb) {
      this.best = { time, splits: e.splits, date: Date.now() };
      store.save(`best:${this.mode}:${this.carId}`, this.best);
      // Geist speichern
      const samples = this.record.map((s) => s.map((v) => Math.round(v * 1000) / 1000));
      store.save(`ghost:${this.mode}:${this.carId}`, { samples, rate: 30 });
    }
    this.finished = { time, medal, isPb, prev: prev ? prev.time : null, splits: e.splits, prevSplits: prev ? prev.splits : null };
    this.app.input.enabled = false;
    this.app.audio.chime(true);
    this.app.hud.setCountdown('');
    setTimeout(() => {
      if (this.finished && this.app.session === this) this.app.ui.showFinish(this.finished, this.trackDef, this.def);
    }, 1100);
    this.app.onRecordsChanged();
  }

  setPaused(on) {
    this.paused = on;
    this.app.audio.pause(on);
  }

  // ------------------------------------------------------------------ Schleife
  update(frameDt) {
    const app = this.app;
    const car = this.car;
    const dt = this.physics.dt;
    this.impactCooldown = Math.max(0, this.impactCooldown - frameDt);
    if (!this.paused) {
      this.handleKeys(app.input.consumePressed());
      const ctrl = app.input.read(frameDt, car.speed);
      if (this.finished) { ctrl.throttle = 0; ctrl.brake = Math.min(1, 0.35); ctrl.steer = 0; }
      car.setInput(ctrl);
      this.acc += Math.min(frameDt, 0.1);
      let steps = 0;
      while (this.acc >= dt && steps < 12) {
        this.physics.step();
        if (this.race) this.race.update(dt, car);
        this.recordStep(dt);
        this.acc -= dt;
        steps++;
      }
      if (steps >= 12) this.acc = 0;
      // Aus der Welt gefallen oder auf dem Dach liegen geblieben
      if (car.pos.y < -30) this.respawn();
      if (car.isUpsideDown() && car.speed < 2) {
        this.stuckTimer += frameDt;
        if (this.stuckTimer > 1.5) app.hud.toast('Auf dem Dach? <span class="kbd">Enter</span> = zurück zum Checkpoint', 0.3);
      } else this.stuckTimer = 0;
    }
    const alpha = this.paused ? 1 : this.acc / dt;

    // Darstellung
    this.view.updateFromSnapshots(car.prevState, car.currState, alpha);
    this.view.setLights(car.brake > 0.05 || (car.hold ? 1 : 0) ? 1 : 0, car.gearbox.gear < 0);
    this.view.setSteeringWheel(car.steerAngle * 9);
    if (this.pgView) this.pgView.update(this.pgPhysics);
    this.updateGhost();
    this.rig.update(this.view, car, frameDt);
    this.sun.follow(this.view.group.position);

    // Ton & Anzeigen
    if (!this.paused) app.audio.update(car);
    const hud = app.hud;
    hud.tick(frameDt);
    hud.drawGauge(car);
    hud.updateLamps(car);
    hud.drawTelemetry(car, frameDt);
    if (this.race) {
      if (this.race.state === 'running') hud.setTimer(this.race.time);
      else if (this.race.state === 'finished' && this.finished) hud.setTimer(this.finished.time);
    } else this.updateMeasure(frameDt);
  }

  recordStep(dt) {
    if (!this.race || this.race.state !== 'running') return;
    this.recordAcc = (this.recordAcc || 0) + dt;
    if (this.recordAcc >= 1 / 30 - 1e-6) {
      this.recordAcc -= 1 / 30;
      const p = this.car.pos, q = this.car.quat;
      this.record.push([p.x, p.y, p.z, q.x, q.y, q.z, q.w]);
    }
  }

  updateGhost() {
    const gv = this.ghostView;
    if (!gv) return;
    const r = this.race;
    const show = this.app.settings.ghost && r.state === 'running';
    gv.group.visible = show;
    if (!show) return;
    const s = this.ghostData.samples;
    const f = r.time * (this.ghostData.rate || 30);
    const i = Math.min(s.length - 2, Math.floor(f));
    if (i < 0) return;
    const t = Math.min(1, f - i);
    const a = s[i], b = s[i + 1];
    gv.group.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    _qa.set(a[3], a[4], a[5], a[6]); _qb.set(b[3], b[4], b[5], b[6]);
    gv.group.quaternion.slerpQuaternions(_qa, _qb, t);
    // Ausblenden, wenn ganz nah am eigenen Auto
    const d = gv.group.position.distanceTo(this.view.group.position);
    gv.group.visible = d > 2.5;
  }

  /** Testgelände: automatische 0-100- und Bremsweg-Messung. */
  updateMeasure(dt) {
    const m = this.measure, car = this.car, hud = this.app.hud;
    const v = car.forwardSpeed * 3.6;
    if (m.state === 'idle') {
      if (Math.abs(v) < 1 && car.input.throttle > 0.5) { m.state = 'accel'; m.t = 0; }
    } else if (m.state === 'accel') {
      m.t += dt;
      if (car.input.throttle < 0.5 || car.input.brake > 0.1) m.state = 'idle';
      else if (v >= 100) { m.lastAccel = m.t; m.bestAccel = Math.min(m.bestAccel ?? 99, m.t); m.state = 'idle'; }
    }
    if (!m.brakeStart && v >= 98 && car.input.brake > 0.9) m.brakeStart = car.pos.clone();
    if (m.brakeStart) {
      if (car.input.brake < 0.5) m.brakeStart = null;
      else if (v < 0.5) { m.lastBrake = m.brakeStart.distanceTo(car.pos); m.brakeStart = null; }
    }
    const parts = [];
    if (m.state === 'accel') parts.push(`0–100: <b>${m.t.toFixed(2)} s</b> …`);
    else if (m.lastAccel) parts.push(`0–100 km/h: <b>${m.lastAccel.toFixed(2)} s</b> (beste ${m.bestAccel.toFixed(2)} s)`);
    if (m.brakeStart) parts.push(`Bremsweg: <b>${m.brakeStart.distanceTo(car.pos).toFixed(1)} m</b> …`);
    else if (m.lastBrake) parts.push(`Bremsweg 100–0: <b>${m.lastBrake.toFixed(1)} m</b>`);
    if (!parts.length) parts.push('Aus dem Stand Vollgas → 0–100 km/h · ab 100 km/h voll bremsen → Bremsweg');
    this._measureHtml !== parts.join(' · ') && hud.setMeasure(this._measureHtml = parts.join(' · '));
  }

  render(renderer) {
    renderer.render(this.scene, this.rig.camera);
  }

  setAspect(a) { this.rig.setAspect(a); }

  dispose() {
    this.app.audio.stopEngine();
    this.physics.removeVehicle(this.car);
    this.physics.dispose();
    this.view.dispose();
    if (this.ghostView) this.ghostView.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

const _qa = new Quaternion(), _qb = new Quaternion();
export { CAMERA_MODES };
