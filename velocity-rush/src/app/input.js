/**
 * Eingabe: Tastatur, Gamepad und Touch werden zu einem gemeinsamen Steuersignal
 * zusammengeführt. Digitale Lenkung (Tasten) wird weich ein- und ausgeblendet.
 */
const KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
};

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // einmalige Tastendrücke (pro Frame abgeholt)
    this.steer = 0;
    this.touch = { throttle: 0, brake: 0, left: 0, right: 0, handbrake: 0 };
    this.gamepadActive = false;
    this.lastPadButtons = [];
    this.enabled = true;
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.gamepadActive = false;
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  any(list) { return list.some((k) => this.down.has(k)); }

  /** Einmalige Aktionen (Neustart, Kamera …) abholen. */
  consumePressed() {
    const p = new Set(this.pressed);
    this.pressed.clear();
    this.pollGamepadButtons(p);
    return p;
  }

  getPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  pollGamepadButtons(out) {
    const pad = this.getPad();
    if (!pad) return;
    const map = { 3: 'KeyC', 8: 'KeyR', 9: 'Escape', 1: 'Enter', 2: 'KeyT' };
    pad.buttons.forEach((b, i) => {
      const was = this.lastPadButtons[i] || false;
      if (b.pressed && !was && map[i]) out.add(map[i]);
      this.lastPadButtons[i] = b.pressed;
    });
  }

  /** Steuersignal für das Fahrzeug (dt in Sekunden, speed in m/s). */
  read(dt, speed) {
    let throttle = this.any(KEYS.throttle) ? 1 : 0;
    let brake = this.any(KEYS.brake) ? 1 : 0;
    let handbrake = this.any(KEYS.handbrake) ? 1 : 0;
    let target = (this.any(KEYS.left) ? 1 : 0) - (this.any(KEYS.right) ? 1 : 0);
    target += this.touch.left - this.touch.right;
    throttle = Math.max(throttle, this.touch.throttle);
    brake = Math.max(brake, this.touch.brake);
    handbrake = Math.max(handbrake, this.touch.handbrake);

    const pad = this.getPad();
    let analogSteer = null;
    if (pad) {
      const ax = pad.axes[0] || 0;
      const rt = pad.buttons[7] ? pad.buttons[7].value : 0;
      const lt = pad.buttons[6] ? pad.buttons[6].value : 0;
      if (Math.abs(ax) > 0.12 || rt > 0.05 || lt > 0.05) this.gamepadActive = true;
      if (this.gamepadActive) {
        const dz = 0.1;
        const a = Math.abs(ax) < dz ? 0 : Math.sign(ax) * (Math.abs(ax) - dz) / (1 - dz);
        analogSteer = -Math.sign(a) * Math.pow(Math.abs(a), 1.6);
        throttle = Math.max(throttle, rt);
        brake = Math.max(brake, lt);
        if (pad.buttons[0] && pad.buttons[0].pressed) handbrake = 1;
      }
    }

    if (analogSteer !== null && target === 0) {
      this.steer = analogSteer;
    } else {
      // Tastatur: weiches Einlenken, schnelleres Zurückstellen; bei Tempo etwas langsamer
      target = Math.max(-1, Math.min(1, target));
      const rateIn = 3.2 / (1 + speed / 40);
      const rateOut = 6.0;
      const rate = target === 0 || Math.sign(target) !== Math.sign(this.steer) ? rateOut : rateIn;
      const d = target - this.steer;
      this.steer += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    }
    if (!this.enabled) return { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    return { throttle, brake, steer: this.steer, handbrake };
  }
}
