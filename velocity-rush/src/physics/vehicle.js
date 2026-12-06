import { Vector3, Quaternion } from 'three';
import { Tire } from './tire.js';
import { Engine } from './engine.js';
import { Gearbox } from './gearbox.js';
import { GROUP_CAR, GROUP_GROUND, GROUP_PROPS, groups } from './world.js';

const AIR_DENSITY = 1.225;
const G = 9.81;
const WHEEL_SUBSTEPS = 8;
const RADS_TO_RPM = 30 / Math.PI;

// Temporäre Vektoren (vermeiden Speicherallokationen im Physikschritt)
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _heading = new Vector3();
const _f = new Vector3();
const _l = new Vector3();
const _force = new Vector3();
const _vc = new Vector3();
const _invQ = new Quaternion();
const _tireOut = {};
const _rv = { x: 0, y: 0, z: 0 };
const _rp = { x: 0, y: 0, z: 0 };

/**
 * Fahrzeug mit Raycast-Radaufhängung, Pacejka-Reifen, Motor, Automatikgetriebe,
 * Differenzialen, Bremsen und Aerodynamik.
 *
 * Das Auto wird ausschließlich über Kräfte und Drehmomente bewegt, die auf den
 * Rapier-Starrkörper wirken. Koordinaten im Fahrzeug: +Z vorne, +Y oben, +X links.
 * Der Ursprung des Starrkörpers liegt im Schwerpunkt.
 */
export class Vehicle {
  constructor(physics, def) {
    this.physics = physics;
    this.def = def;
    const R = physics.R;
    const world = physics.world;
    const ch = def.chassis;

    const desc = R.RigidBodyDesc.dynamic()
      .setAdditionalMassProperties(ch.mass, { x: 0, y: 0, z: 0 }, ch.inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setLinearDamping(0)
      .setAngularDamping(0.03);
    this.body = world.createRigidBody(desc);
    this.colliderHandles = new Set();
    for (const c of ch.colliders) {
      const r = Math.min(c.r ?? 0.05, c.hx * 0.9, c.hy * 0.9, c.hz * 0.9);
      const cd = R.ColliderDesc.roundCuboid(c.hx - r, c.hy - r, c.hz - r, r)
        .setTranslation(c.x, c.y, c.z)
        .setDensity(0)
        .setFriction(0.4)
        .setRestitution(0.12)
        .setCollisionGroups(groups(GROUP_CAR, GROUP_GROUND | GROUP_PROPS | GROUP_CAR))
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(ch.mass * 4);
      const col = world.createCollider(cd, this.body);
      this.colliderHandles.add(col.handle);
    }

    this.mass = ch.mass;
    this.inertia = ch.inertia;
    this.engine = new Engine(def.engine);
    this.gearbox = new Gearbox(def.transmission);

    // --- Räder ---
    this.wheels = def.wheels.map((w, i) => ({
      index: i,
      name: w.name,
      axle: w.axle,          // 0 = vorne, 1 = hinten
      side: w.side,          // +1 = links, -1 = rechts
      local: new Vector3(w.x, w.y, w.z), // Federbein-Aufnahme (Raystart)
      radius: w.radius,
      width: w.width,
      inertia: w.inertia,
      restLength: w.restLength,   // Federweg-Länge bei voll ausgefedertem Rad
      maxCompression: w.maxCompression,
      springRate: w.springRate,
      bumpDamping: w.bumpDamping,
      reboundDamping: w.reboundDamping,
      bumpStopRate: w.bumpStopRate,
      rollCenterHeight: w.rollCenterHeight,
      steerable: w.steerable,
      driven: w.driven,
      brakeShare: w.brakeShare,
      handbrake: w.handbrake,
      tire: new Tire(w.tire),
      // Zustand
      contact: false,
      compression: 0,
      suspLength: w.restLength,
      visualSuspLength: w.restLength,
      compressionVel: 0,
      contactPoint: new Vector3(),
      normal: new Vector3(0, 1, 0),
      hardpoint: new Vector3(),
      surface: null,
      collider: null,
      suspForce: 0,
      Fz: 0,
      omega: 0,
      angle: 0,
      steer: 0,
      slipRatio: 0,
      slipAngle: 0,
      combinedSlip: 0,
      Fx: 0,
      Fy: 0,
      vx: 0,
      vy: 0,
      slideSpeed: 0,
      driveTorque: 0,
      brakeTorque: 0,
    }));
    this.drivenIdx = this.wheels.filter((w) => w.driven).map((w) => w.index);

    // --- Zustand ---
    this.pos = new Vector3();
    this.quat = new Quaternion();
    this.vel = new Vector3();
    this.angVel = new Vector3();
    this.up = new Vector3(0, 1, 0);
    this.fwd = new Vector3(0, 0, 1);
    this.left = new Vector3(1, 0, 0);
    this.prevVel = new Vector3();
    this.accel = new Vector3();       // gemessene Beschleunigung (Welt)
    this.gForce = new Vector3();      // spezifische Kraft im Fahrzeugsystem (x=quer links, y=vertikal, z=längs)
    this.gForceSmooth = new Vector3();
    this.speed = 0;
    this.forwardSpeed = 0;
    this.bodySlipAngle = 0;
    this.steerAngle = 0;
    this.clutchLocked = false;
    this.axleTorque = 0;
    this.drivenAirborne = false;
    this.wheelsOnGround = 0;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.hold = false; // true = Fahrzeug wird in der Startaufstellung gehalten
    this.throttle = 0; // wirksames Gas (nach Fahrtrichtungslogik)
    this.brake = 0;
    this.settings = { abs: def.brakes.abs ?? true, tcs: true };
    this.tcsFactor = 1;
    this.tcsInt = 1;
    this.tcsActive = false;
    this.absActive = false;
    this.wheelSpin = false;
    this._driveT = [0, 0, 0, 0];
    this._sumFx = [0, 0, 0, 0];
    this._sumFy = [0, 0, 0, 0];
    this._sumReact = [0, 0, 0, 0];
    this.time = 0;

    // Interpolationszustände für die Grafik
    this.prevState = this.makeSnapshot();
    this.currState = this.makeSnapshot();
  }

  makeSnapshot() {
    return {
      pos: new Vector3(),
      quat: new Quaternion(),
      wheels: this.wheels.map(() => ({ suspLength: 0, angle: 0, steer: 0 })),
    };
  }

  /** Fahrzeug an Position/Orientierung zurücksetzen (Neustart). */
  reset(position, quaternion) {
    const b = this.body;
    b.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
    b.setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.resetForces(true);
    b.resetTorques(true);
    for (const w of this.wheels) {
      w.omega = 0; w.contact = false; w.compression = 0; w.Fz = 0;
      w.suspLength = w.restLength; w.visualSuspLength = w.restLength;
      w.slipRatio = 0; w.slipAngle = 0; w.Fx = 0; w.Fy = 0;
    }
    this.engine.rpm = this.engine.idleRpm;
    this.engine.boost = 0;
    this.gearbox.gear = 1;
    this.gearbox.targetGear = 1;
    this.gearbox.shiftTimer = 0;
    this.gearbox.holdTimer = 0;
    this.steerAngle = 0;
    this.clutchLocked = false;
    this.readBodyState();
    this.prevVel.copy(this.vel);
    this.gForce.set(0, 1, 0);
    this.gForceSmooth.set(0, 1, 0);
    this.storeSnapshot(this.currState);
    this.storeSnapshot(this.prevState);
  }

  destroy() {
    if (!this.body) return; // schon entfernt
    this.physics.world.removeRigidBody(this.body);
    this.body = null;
  }

  setInput(inp) {
    this.input.throttle = clamp(inp.throttle ?? 0, 0, 1);
    this.input.brake = clamp(inp.brake ?? 0, 0, 1);
    this.input.steer = clamp(inp.steer ?? 0, -1, 1);
    this.input.handbrake = clamp(inp.handbrake ?? 0, 0, 1);
  }

  readBodyState() {
    const b = this.body;
    const t = b.translation();
    const r = b.rotation();
    const lv = b.linvel();
    const av = b.angvel();
    this.pos.set(t.x, t.y, t.z);
    this.quat.set(r.x, r.y, r.z, r.w);
    this.vel.set(lv.x, lv.y, lv.z);
    this.angVel.set(av.x, av.y, av.z);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.fwd.set(0, 0, 1).applyQuaternion(this.quat);
    this.left.set(1, 0, 0).applyQuaternion(this.quat);
    this.speed = this.vel.length();
    this.forwardSpeed = this.vel.dot(this.fwd);
  }

  /** Geschwindigkeit eines Punkts des Fahrzeugs (Welt). Ursprung = Schwerpunkt. */
  pointVelocity(p, out) {
    _v3.subVectors(p, this.pos);
    return out.crossVectors(this.angVel, _v3).add(this.vel);
  }

  /**
   * Effektive Masse des Fahrzeugs an Punkt p in Richtung d:
   *   1/m_eff = 1/m + (r × d)ᵀ I⁻¹ (r × d)
   */
  effectiveMass(p, d) {
    _v3.subVectors(p, this.pos).cross(d);
    _invQ.copy(this.quat).invert();
    _v3.applyQuaternion(_invQ);
    const I = this.inertia;
    const inv = 1 / this.mass + (_v3.x * _v3.x) / I.x + (_v3.y * _v3.y) / I.y + (_v3.z * _v3.z) / I.z;
    return 1 / inv;
  }

  // ------------------------------------------------------------------
  //  Physikschritt (vor world.step): Kräfte berechnen und anbringen
  // ------------------------------------------------------------------
  preStep(dt) {
    const b = this.body;
    b.resetForces(true);
    b.resetTorques(true);
    this.readBodyState();
    this.time += dt;

    this.updateDirection();
    this.updateSteering(dt);
    this.updateSuspension(dt);
    this.updateDrivetrainAndTires(dt);
    this.applyAerodynamics();
  }

  /** Fahrtrichtungslogik: im Rückwärtsgang tauschen Gas und Bremse. */
  updateDirection() {
    const inp = this.input;
    if (this.hold) {
      // Startaufstellung: Bremse gehalten, Kupplung offen – Motor darf hochdrehen
      this.throttle = inp.throttle;
      this.brake = 1;
    } else if (this.gearbox.gear === -1 || (this.gearbox.isShifting && this.gearbox.targetGear === -1)) {
      // Rückwärtsgang: Gas und Bremse tauschen, Rückwärtstempo begrenzt (~45 km/h)
      this.throttle = this.forwardSpeed < -12.5 ? 0 : inp.brake;
      this.brake = inp.throttle;
    } else {
      this.throttle = inp.throttle;
      this.brake = inp.brake;
    }
  }

  /** Geschwindigkeitsabhängiger Lenkwinkel mit Ackermann-Geometrie. */
  updateSteering(dt) {
    const st = this.def.steering;
    const v = Math.abs(this.forwardSpeed);
    // Schwimmwinkel an der Vorderachse (für Gegenlenken beim Driften)
    const vLat = this.vel.dot(this.left) + this.angVel.dot(this.up) * this.def.geometry.frontAxleZ;
    const betaFront = v > 2 ? Math.atan2(vLat, Math.max(v, 0.1)) : 0;
    this.bodySlipAngle = v > 2 ? Math.atan2(this.vel.dot(this.left), v) : 0;

    let maxAngle = st.maxAngle;
    if (v > 3) {
      // Lenkwinkel, mit dem die Vorderreifen etwa am Haftungsmaximum arbeiten
      const L = this.def.geometry.wheelbase;
      const kinematic = L * st.gripRef * G / (v * v);
      const limit = kinematic + st.slipAllowance + Math.abs(betaFront) * 1.05;
      maxAngle = Math.min(st.maxAngle, Math.max(st.minAngle, limit));
    }
    this.maxSteerNow = maxAngle;
    const target = this.input.steer * maxAngle;
    const maxDelta = st.rate * dt;
    this.steerAngle += clamp(target - this.steerAngle, -maxDelta, maxDelta);

    // Ackermann
    const d = this.steerAngle;
    const L = this.def.geometry.wheelbase;
    const halfTrack = this.def.geometry.frontTrack / 2;
    let inner = Math.abs(d), outer = Math.abs(d);
    if (Math.abs(d) > 1e-4) {
      const Rt = L / Math.tan(Math.abs(d));
      const ack = st.ackermann;
      inner = lerp(Math.abs(d), Math.atan(L / Math.max(Rt - halfTrack, 0.1)), ack);
      outer = lerp(Math.abs(d), Math.atan(L / (Rt + halfTrack)), ack);
    }
    const sgn = Math.sign(d);
    for (const w of this.wheels) {
      if (!w.steerable) { w.steer = 0; continue; }
      const isInner = (sgn > 0 && w.side > 0) || (sgn < 0 && w.side < 0);
      w.steer = sgn * (isInner ? inner : outer);
    }
  }

  /** Raycast-Federung: Federn, Dämpfer, Anschlagpuffer und Stabilisatoren. */
  updateSuspension(dt) {
    const physics = this.physics;
    const down = _v1.copy(this.up).negate();
    let onGround = 0;

    for (const w of this.wheels) {
      const hp = w.hardpoint.copy(w.local).applyQuaternion(this.quat).add(this.pos);
      const maxDist = w.restLength + w.radius;
      const hit = physics.castWheelRay(hp, down, maxDist, this.body);
      w.contact = false;
      if (hit) {
        const n = hit.normal;
        w.normal.set(n.x, n.y, n.z);
        if (w.normal.dot(this.up) > 0.3) {
          const dist = hit.timeOfImpact;
          w.contact = true;
          w.collider = hit.collider;
          w.surface = physics.surfaceOf(hit.collider);
          w.contactPoint.copy(down).multiplyScalar(dist).add(hp);
          let comp = w.restLength - (dist - w.radius);
          // Fahrbahnunebenheit (abhängig vom Belag)
          if (w.surface.roughness > 0) {
            comp += w.surface.roughness * valueNoise(w.contactPoint.x * 1.7, w.contactPoint.z * 1.7);
          }
          w.compression = Math.max(0, comp);
          w.suspLength = w.restLength - w.compression;
        }
      }
      if (!w.contact) {
        w.compression = 0;
        w.suspLength = w.restLength;
        w.Fz = 0;
        w.surface = null;
      } else onGround++;
    }
    this.wheelsOnGround = onGround;

    // Stabilisatoren (Anti-Roll-Bars): Kraft proportional zur Einfederungsdifferenz
    const arb = [0, 0, 0, 0];
    for (let axle = 0; axle < 2; axle++) {
      const wl = this.wheels[axle * 2];
      const wr = this.wheels[axle * 2 + 1];
      const k = axle === 0 ? this.def.suspension.frontAntiRoll : this.def.suspension.rearAntiRoll;
      const diff = wl.compression - wr.compression;
      arb[axle * 2] = k * diff;
      arb[axle * 2 + 1] = -k * diff;
    }

    for (const w of this.wheels) {
      if (!w.contact) { w.suspForce = 0; w.compressionVel = 0; continue; }
      const vp = this.pointVelocity(w.hardpoint, _v2);
      const compVel = -vp.dot(this.up);
      w.compressionVel = compVel;
      let spring = w.springRate * w.compression;
      let damper = compVel > 0 ? w.bumpDamping * compVel : w.reboundDamping * compVel;
      if (w.compression > w.maxCompression) {
        // progressiver Anschlagpuffer
        const x = w.compression - w.maxCompression;
        spring += w.bumpStopRate * x * (1 + x / 0.015);
        if (compVel > 0) damper += w.bumpDamping * 2.5 * compVel;
      }
      let force = spring + damper + arb[w.index];
      force = clamp(force, 0, this.mass * G * 6);
      w.suspForce = force;
      w.Fz = force * clamp(w.normal.dot(this.up), 0, 1);
      // Normalkraft im Kontaktpunkt entlang der Flächennormalen
      _force.copy(w.normal).multiplyScalar(w.Fz);
      this.addForceAtPoint(_force, w.contactPoint);
    }
  }

  /** Drehmomentverteilung über Differenziale (offen / Sperre / Viskokupplung). */
  distributeTorque(axleTorque, out) {
    const dt = this.def.drivetrain;
    const w = this.wheels;
    const axleDiff = (T, iL, iR, lsd) => {
      let bias = 0;
      if (lsd) {
        const maxBias = lsd.preload + lsd.lock * Math.abs(T);
        bias = clamp(lsd.viscous * (w[iR].omega - w[iL].omega), -maxBias, maxBias);
      }
      out[iL] = T * 0.5 + bias;
      out[iR] = T * 0.5 - bias;
    };
    out[0] = out[1] = out[2] = out[3] = 0;
    if (dt.layout === 'RWD') {
      axleDiff(axleTorque, 2, 3, dt.rearDiff);
    } else if (dt.layout === 'FWD') {
      axleDiff(axleTorque, 0, 1, dt.frontDiff);
    } else {
      let Tf = axleTorque * dt.frontSplit;
      let Tr = axleTorque - Tf;
      const c = dt.centerCoupling;
      if (c) {
        const dw = 0.5 * (w[2].omega + w[3].omega) - 0.5 * (w[0].omega + w[1].omega);
        const maxT = c.preload + c.lock * Math.abs(axleTorque);
        const t = clamp(c.viscous * dw, -maxT, maxT);
        Tf += t; Tr -= t;
      }
      axleDiff(Tf, 0, 1, dt.frontDiff);
      axleDiff(Tr, 2, 3, dt.rearDiff);
    }
  }

  /** Motor, Kupplung, Getriebe, Bremsen und Reifenkräfte (mit Rad-Unterschritten). */
  updateDrivetrainAndTires(dt) {
    const eng = this.engine;
    const gb = this.gearbox;
    const def = this.def;
    const wheels = this.wheels;

    // --- Traktionskontrolle (optional): Gas zurücknehmen bei Antriebsschlupf ---
    const gearSign = Math.sign(gb.totalRatio) || 1;
    let spin = -1;
    for (const i of this.drivenIdx) {
      const w = wheels[i];
      if (!w.contact) continue;
      const slipV = (w.omega * w.radius - w.vx) * gearSign;
      const allowed = 0.5 + 0.07 * Math.abs(w.vx); // erlaubter Schlupf ≈ Reifen-Spitzenschlupf
      spin = Math.max(spin, (slipV - allowed) / allowed);
      // Kombinierter Schlupf deutlich über dem Haftmaximum (Antriebsrad rutscht in der Kurve)
      if (slipV > 0 && Math.abs(w.vx) > 4) spin = Math.max(spin, (w.combinedSlip - 1.2) / 1.2);
    }
    this.wheelSpin = spin > 0.5;
    if (this.settings.tcs) {
      // Proportionalregler: Motormoment so weit reduzieren, dass der Schlupf am Haftmaximum bleibt
      const e = clamp(spin, -0.5, 2);
      this.tcsInt = clamp(this.tcsInt - dt * 3 * e, 0.15, 1);       // I-Anteil
      this.tcsFactor = clamp(this.tcsInt - 0.35 * Math.max(0, e), 0.1, 1); // + P-Anteil
      this.tcsActive = this.tcsFactor < 0.97 && this.throttle > 0.05;
    } else {
      this.tcsFactor = 1;
      this.tcsActive = false;
    }
    const throttle = this.throttle * (this.settings.tcs ? this.tcsFactor : 1);

    // --- Motor & Kupplung ---
    let wSum = 0;
    for (const i of this.drivenIdx) wSum += wheels[i].omega;
    const wAvg = wSum / this.drivenIdx.length;
    const ratio = gb.totalRatio;
    const eff = def.transmission.efficiency;
    eng.updateLimiter(dt);
    eng.updateBoost(dt, throttle);
    let axleTorque = 0;
    // Getriebe-/Antriebswellen-Trägheit dreht immer mit den Antriebsrädern
    let extraInertia = (def.transmission.drivelineInertia ?? 0.03) * ratio * ratio / this.drivenIdx.length;
    if (gb.isShifting || ratio === 0 || this.hold) {
      // Kupplung offen: Motor dreht frei Richtung Zieldrehzahl
      const tr = gb.ratioOf(gb.targetGear);
      const target = this.hold
        ? eng.idleRpm + throttle * (eng.redlineRpm * 0.85 - eng.idleRpm)
        : Math.max(eng.idleRpm, Math.abs(wAvg * tr) * RADS_TO_RPM);
      eng.rpm += (target - eng.rpm) * Math.min(1, dt * 14);
      this.clutchLocked = false;
      eng.load = 0;
    } else {
      const wheelRpm = wAvg * ratio * RADS_TO_RPM; // > 0, wenn die Räder in Gangrichtung drehen
      // Kupplung schließt, sobald die Raddrehzahl die Motordrehzahl erreicht
      // (beim Anfahren wird der Motor auf Anfahrdrehzahl gehalten).
      const engageRpm = this.clutchLocked ? eng.idleRpm * 0.95 : Math.max(eng.idleRpm * 1.12, eng.rpm - 150);
      if (wheelRpm > engageRpm) {
        this.clutchLocked = true;
        eng.rpm = wheelRpm;
        const Te = eng.torque(eng.rpm, throttle);
        axleTorque = Te * ratio * (Te > 0 ? eff : 1);
        extraInertia += eng.inertia * ratio * ratio / this.drivenIdx.length;
        eng.load = Te / eng.peakTorque;
      } else {
        // Anfahren: schleifende Kupplung hält den Motor auf Anfahrdrehzahl
        this.clutchLocked = false;
        const target = eng.idleRpm + throttle * (def.transmission.launchRpm - eng.idleRpm);
        eng.rpm += (target - eng.rpm) * Math.min(1, dt * 9);
        eng.rpm = Math.max(eng.rpm, wheelRpm, eng.idleRpm * 0.9);
        const Te = throttle > 0.01 ? Math.max(0, eng.torque(eng.rpm, throttle)) : 0;
        axleTorque = Te * ratio * eff;
        eng.load = Te / eng.peakTorque;
      }
    }
    if (eng.rpm > eng.limiterRpm + 300) eng.rpm = eng.limiterRpm + 300;
    eng.throttle = throttle;
    this.axleTorque = axleTorque;

    // --- Kontaktgeometrie & Geschwindigkeiten ---
    for (const w of wheels) {
      // Radachse (für Reaktionsmomente), auch in der Luft
      w.axis = w.axis || new Vector3();
      w.axis.copy(this.left).multiplyScalar(Math.cos(w.steer)).addScaledVector(this.fwd, -Math.sin(w.steer));
      if (!w.contact) { w.vx = 0; w.vy = 0; continue; }
      _heading.copy(this.fwd).multiplyScalar(Math.cos(w.steer))
        .addScaledVector(this.left, Math.sin(w.steer));
      // Radrichtung in die Kontaktebene projizieren
      const n = w.normal;
      w.f = w.f || new Vector3();
      w.l = w.l || new Vector3();
      w.f.copy(_heading).addScaledVector(n, -_heading.dot(n)).normalize();
      w.l.crossVectors(n, w.f).normalize();
      this.pointVelocity(w.contactPoint, _vc);
      w.vx = _vc.dot(w.f);
      w.vy = _vc.dot(w.l);
    }

    // --- Bremsmomente ---
    const br = def.brakes;
    for (const w of wheels) {
      let Tb = this.brake * br.maxTorque * w.brakeShare;
      if (w.handbrake) Tb += this.input.handbrake * br.handbrakeTorque * 0.5;
      w.brakeTorque = Tb;
    }

    // --- Rad-Unterschritte: Raddrehzahl implizit integrieren ---
    const N = WHEEL_SUBSTEPS;
    const h = dt / N;
    const driveT = this._driveT;
    const sumFx = this._sumFx, sumFy = this._sumFy, sumReact = this._sumReact;
    for (let i = 0; i < 4; i++) { sumFx[i] = 0; sumFy[i] = 0; sumReact[i] = 0; }
    const absOn = this.settings.abs;
    let absActive = false;
    for (let s = 0; s < N; s++) {
      this.distributeTorque(axleTorque, driveT);
      for (const w of wheels) {
        const r = w.radius;
        const I = w.inertia + (w.driven ? extraInertia : 0);
        let Fx = 0, dFdw = 0, rollT = 0;
        if (w.contact) {
          w.tire.compute(w.Fz, w.vx, w.vy, w.omega, r, w.surface, _tireOut);
          Fx = _tireOut.Fx;
          dFdw = Math.max(0, _tireOut.dFxdOmega);
          sumFx[w.index] += Fx;
          sumFy[w.index] += _tireOut.Fy;
          w.slipRatio = _tireOut.slipRatio;
          w.slipAngle = _tireOut.slipAngle;
          w.combinedSlip = _tireOut.combinedSlip;
          w.mu = _tireOut.mu;
          // Rollwiderstand (Walkarbeit des Reifens) als Moment an der Radnabe
          rollT = w.surface.rollRes * w.Fz * r;
        }
        const denom = I + h * r * dFdw; // implizite Integration: I + h·r·dFx/dω
        const Td = driveT[w.index];
        const free = w.omega + h * (Td - r * Fx) / denom;
        let Tb = w.brakeTorque;
        if (absOn && Tb > 0 && w.contact && Math.abs(w.vx) > 2.5 && w.slipRatio < -br.absSlip) {
          Tb *= 0.2; // ABS löst den Bremsdruck kurz
          absActive = true;
        }
        // Bremse + Rollwiderstand wirken wie Coulomb-Reibung (können das Rad blockieren)
        const Tfric = Tb + rollT;
        const dwb = h * Tfric / denom;
        let TfricEff;
        if (Math.abs(free) <= dwb) { TfricEff = free * denom / h; w.omega = 0; }
        else { TfricEff = Math.sign(free) * Tfric; w.omega = free - Math.sign(free) * dwb; }
        // Moment, das Antrieb und Bremse über die Aufhängung aufs Rad bringen
        const brakePart = Tfric > 0 ? TfricEff * (Tb / Tfric) : 0;
        sumReact[w.index] += Td - brakePart;
        w.driveTorque = Td;
      }
    }
    this.absActive = absActive;

    // --- Reifenkräfte und Reaktionsmomente auf das Fahrzeug anwenden ---
    const nContact = Math.max(1, this.wheelsOnGround);
    for (const w of wheels) {
      // Reaktionsmoment von Antrieb/Bremse auf die Karosserie (z. B. Nicken beim
      // Bremsen in der Luft, Aufbäumen beim Durchdrehen der Räder)
      const react = sumReact[w.index] / N;
      if (react !== 0) {
        _v2.copy(w.axis).multiplyScalar(-react);
        _rv.x = _v2.x; _rv.y = _v2.y; _rv.z = _v2.z;
        this.body.addTorque(_rv, true);
      }
      if (!w.contact) { w.Fx = 0; w.Fy = 0; w.slipRatio = 0; w.slipAngle = 0; w.combinedSlip = 0; w.slideSpeed = 0; continue; }
      let Fx = sumFx[w.index] / N;
      let Fy = sumFy[w.index] / N;
      // Niedriggeschwindigkeits-Begrenzung: Kraft darf die Rutschgeschwindigkeit
      // innerhalb eines Schritts höchstens auf null bringen (kein Überschwingen).
      const slipVx = w.vx - w.omega * w.radius;
      const mx = this.effectiveMass(w.contactPoint, w.f) / nContact;
      const capX = mx * Math.abs(slipVx) / dt;
      if (Math.abs(Fx) > capX && Math.sign(Fx) === -Math.sign(slipVx)) Fx = Math.sign(Fx) * capX;
      const my = this.effectiveMass(w.contactPoint, w.l) / nContact;
      const capY = my * Math.abs(w.vy) / dt;
      if (Math.abs(Fy) > capY) Fy = Math.sign(Fy) * capY;
      w.Fx = Fx;
      w.Fy = Fy;
      w.slideSpeed = Math.hypot(slipVx, w.vy);
      // Längskraft wirkt über die Radnabe auf die Karosserie …
      _force.copy(w.f).multiplyScalar(Fx);
      _v1.copy(w.hardpoint).addScaledVector(this.up, -w.suspLength);
      this.addForceAtPoint(_force, _v1);
      // … Seitenkraft im Kontaktpunkt (leicht angehoben: Rollzentrum)
      _force.copy(w.l).multiplyScalar(Fy);
      _v1.copy(w.contactPoint).addScaledVector(this.up, w.rollCenterHeight);
      this.addForceAtPoint(_force, _v1);
      // Einsinkwiderstand auf weichem Untergrund (Gras, Schotter): wirkt gegen die
      // Bewegungsrichtung des Kontaktpunkts, proportional zur Radlast
      const sink = w.surface.sinkDrag;
      const vc = Math.hypot(w.vx, w.vy);
      if (sink > 0 && vc > 0.05) {
        let Fs = sink * (w.Fz / 3000) * Math.min(vc, 25);
        Fs = Math.min(Fs, mx * vc / dt);
        _force.copy(w.f).multiplyScalar(-w.vx / vc * Fs).addScaledVector(w.l, -w.vy / vc * Fs);
        this.addForceAtPoint(_force, w.contactPoint);
      }
    }
  }

  /** Luftwiderstand und Abtrieb. */
  applyAerodynamics() {
    const a = this.def.aero;
    const v = this.speed;
    if (v < 0.1) return;
    // Luftwiderstand: F = ½ ρ cw A v²
    const drag = 0.5 * AIR_DENSITY * a.dragArea * v;
    _force.copy(this.vel).multiplyScalar(-drag);
    _v1.copy(this.pos).addScaledVector(this.up, a.dragHeight);
    this.addForceAtPoint(_force, _v1);
    // Abtrieb: F = ½ ρ cA A v² (Anteil vorne/hinten)
    const vf = this.forwardSpeed;
    const down = 0.5 * AIR_DENSITY * a.liftArea * vf * vf;
    if (down > 0) {
      const g = this.def.geometry;
      _force.copy(this.up).multiplyScalar(-down * a.frontBalance);
      _v1.copy(this.pos).addScaledVector(this.fwd, g.frontAxleZ);
      this.addForceAtPoint(_force, _v1);
      _force.copy(this.up).multiplyScalar(-down * (1 - a.frontBalance));
      _v1.copy(this.pos).addScaledVector(this.fwd, g.rearAxleZ);
      this.addForceAtPoint(_force, _v1);
    }
  }

  addForceAtPoint(f, p) {
    _rv.x = f.x; _rv.y = f.y; _rv.z = f.z;
    _rp.x = p.x; _rp.y = p.y; _rp.z = p.z;
    this.body.addForceAtPoint(_rv, _rp, true);
  }

  // ------------------------------------------------------------------
  //  Nach world.step: Zustände, Getriebe, Telemetrie
  // ------------------------------------------------------------------
  postStep(dt) {
    this.readBodyState();
    // gemessene spezifische Kraft (was ein Beschleunigungssensor anzeigt)
    this.accel.subVectors(this.vel, this.prevVel).divideScalar(dt);
    this.prevVel.copy(this.vel);
    _v1.copy(this.accel);
    _v1.y += G;
    this.gForce.set(_v1.dot(this.left) / G, _v1.dot(this.up) / G, _v1.dot(this.fwd) / G);
    this.gForceSmooth.lerp(this.gForce, Math.min(1, dt * 12));

    // Räder: Drehwinkel und (geglättete) Federwege für die Darstellung
    let drivenAir = true;
    for (const w of this.wheels) {
      w.angle = (w.angle + w.omega * dt) % (Math.PI * 2);
      if (w.contact) w.visualSuspLength = w.suspLength;
      else w.visualSuspLength += (w.restLength - w.visualSuspLength) * Math.min(1, dt * 25);
      if (w.driven && w.contact) drivenAir = false;
    }
    this.drivenAirborne = drivenAir;

    if (!this.hold) this.gearbox.update(dt, {
      rpm: this.engine.rpm,
      throttle: this.throttle,
      throttleInput: this.input.throttle,
      brakeInput: this.input.brake,
      speed: this.forwardSpeed,
      airborne: drivenAir,
      wheelSpin: this.wheelSpin,
    });

    // Interpolationszustände
    const tmp = this.prevState;
    this.prevState = this.currState;
    this.currState = tmp;
    this.storeSnapshot(this.currState);
  }

  storeSnapshot(s) {
    s.pos.copy(this.pos);
    s.quat.copy(this.quat);
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      s.wheels[i].suspLength = w.visualSuspLength;
      s.wheels[i].angle = w.angle;
      s.wheels[i].steer = w.steer;
    }
  }

  /** Daten für Anzeige, Telemetrie und Sound. */
  get rpm() { return this.engine.rpm; }
  get gear() { return this.gearbox.gear; }
  get speedKmh() { return this.forwardSpeed * 3.6; }

  isUpsideDown() { return this.up.y < 0.2; }
}

// ---------------------------------------------------------------------
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

/** Glattes 2D-Wertrauschen im Bereich [-1, 1] (für Fahrbahnunebenheit). */
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h & 0xffff) / 0x8000 - 1;
}
export function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
