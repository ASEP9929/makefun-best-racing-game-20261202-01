// input.js — keyboard and mouse input for Ember Circuit.
//
// Keyboard: arrows or WASD to drive, Space to brake hard, R to restart, P to
// pause, M to mute, Enter to start. Mouse: click the on-screen buttons (start,
// restart, mute) and the title screen. Touch is not the target platform.

export class RaceInput {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.clicks = [];
    this.pressed = new Set(); // keys pressed since last consume
    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.clicks.push({ x: (e.clientX - rect.left) * (canvas.width / rect.width), y: (e.clientY - rect.top) * (canvas.height / rect.height) });
    });
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  down(key) {
    return this.keys.has(key);
  }

  /** True once for a key pressed since the last frame. */
  wasPressed(key) {
    if (this.pressed.has(key)) {
      this.pressed.delete(key);
      return true;
    }
    return false;
  }

  consumeClicks() {
    const out = this.clicks;
    this.clicks = [];
    return out;
  }

  endFrame() {
    this.pressed.clear();
  }

  /** Driving input: steer -1..1, throttle 0..1, brake 0..1. */
  drive() {
    let steer = 0;
    if (this.down('arrowleft') || this.down('a')) steer -= 1;
    if (this.down('arrowright') || this.down('d')) steer += 1;
    let throttle = 0;
    if (this.down('arrowup') || this.down('w')) throttle = 1;
    let brake = 0;
    if (this.down('arrowdown') || this.down('s') || this.down(' ')) brake = 1;
    return { steer, throttle, brake };
  }
}
