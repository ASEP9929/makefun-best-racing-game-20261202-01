// render.js — canvas rendering and the HUD for Ember Circuit.
//
// One camera follows the player car. The renderer draws the world (grass, gravel
// runoff, asphalt, kerbs, the chequered start line, skid marks, smoke and sparks)
// and then the interface on top: lap counter, speed readout, race position, race
// clock, minimap, countdown lights and the title / finish screens. Nothing on the
// HUD covers the road ahead of the car.

import { TRACK } from './track.js';

const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cameraX = 0;
    this.cameraY = 0;
    this.zoom = 0.9;
    this.skidMarks = [];
    this.particles = [];
    this.buttons = []; // {x, y, w, h, id} in screen pixels, rebuilt every frame
  }

  resizeToWindow() {
    const w = Math.min(window.innerWidth, 1600);
    const h = Math.min(window.innerHeight, 1000);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  worldToScreen(x, y) {
    return {
      x: (x - this.cameraX) * this.zoom + this.canvas.width / 2,
      y: (y - this.cameraY) * this.zoom + this.canvas.height / 2,
    };
  }

  addSkidMark(x, y, angle) {
    this.skidMarks.push({ x, y, angle, life: 1 });
    if (this.skidMarks.length > 900) this.skidMarks.splice(0, this.skidMarks.length - 900);
  }

  addParticle(x, y, kind) {
    this.particles.push({ x, y, kind, life: 1, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60 });
    if (this.particles.length > 400) this.particles.shift();
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt * 1.6;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const m of this.skidMarks) m.life -= dt * 0.03;
    this.skidMarks = this.skidMarks.filter((m) => m.life > 0);
  }

  drawWorld(player, cars, raceTimeMs) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    // Ease the camera toward the player, looking slightly ahead of the car.
    const lookX = player.x + Math.cos(player.angle) * 90;
    const lookY = player.y + Math.sin(player.angle) * 90;
    this.cameraX += (lookX - this.cameraX) * 0.12;
    this.cameraY += (lookY - this.cameraY) * 0.12;

    // Grass.
    ctx.fillStyle = '#2d5a2e';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2 - this.cameraX * this.zoom, H / 2 - this.cameraY * this.zoom);
    ctx.scale(this.zoom, this.zoom);
    // Mown stripes on the grass, for speed sensation.
    ctx.fillStyle = '#2a522b';
    for (let gx = -200; gx < 2200; gx += 240) ctx.fillRect(gx, -100, 120, 1100);
    for (let gy = -100; gy < 1000; gy += 240) ctx.fillRect(-200, gy, 2400, 120);
    this.drawTrack(ctx);
    this.drawSkidMarks(ctx);
    this.drawParticles(ctx);
    for (const car of cars) this.drawCar(ctx, car);
    ctx.restore();

    // Speed lines at the screen edge when flat out.
    const speedNorm = Math.min(1, Math.abs(player.speed) / 620);
    if (speedNorm > 0.75) {
      ctx.strokeStyle = `rgba(255,255,255,${(speedNorm - 0.75) * 1.6})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + raceTimeMs * 0.0002;
        const r0 = Math.min(W, H) * 0.48;
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0);
        ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 26), H / 2 + Math.sin(a) * (r0 + 26));
        ctx.stroke();
      }
    }
  }

  drawTrack(ctx) {
    const s = TRACK.samples;
    const n = s.length;
    const half = TRACK.halfWidth;
    // Outer gravel runoff.
    this.traceOutline(ctx, half + 34);
    ctx.fillStyle = '#8a7a5a';
    ctx.fill();
    // Asphalt.
    this.traceOutline(ctx, half);
    ctx.fillStyle = '#33373d';
    ctx.fill();
    // Centre dashes.
    ctx.strokeStyle = 'rgba(240,240,220,0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]);
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i <= n; i++) ctx.lineTo(s[i % n].x, s[i % n].y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Edge lines: white outside, red/white kerb on the inside of the hairpin.
    ctx.strokeStyle = '#f5f5f0';
    ctx.lineWidth = 3;
    this.traceEdge(ctx, half - 3, 1);
    ctx.stroke();
    this.traceEdge(ctx, half - 3, -1);
    ctx.stroke();
    // Kerb stripes on the two tightest corners (samples with high curvature).
    ctx.lineWidth = 8;
    for (let i = 0; i < n; i++) {
      if (s[i].curvature < 0.045) continue;
      ctx.strokeStyle = (Math.floor(s[i].distance / 40) % 2 === 0) ? '#e11d48' : '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(s[i].x + s[i].nx * (half - 6), s[i].y + s[i].ny * (half - 6));
      ctx.lineTo(s[i].x + s[i].nx * half, s[i].y + s[i].ny * half);
      ctx.stroke();
    }
    // Chequered start/finish line at sample 0.
    const start = s[0];
    for (let r = -2; r < 2; r++) {
      for (let c = 0; c < 8; c++) {
        const along = r * 7;
        const across = -half + 14 + c * 14;
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
        ctx.fillRect(
          start.x + start.tx * along + start.nx * across - 3.5,
          start.y + start.ty * along + start.ny * across - 3.5, 7, 7);
      }
    }
    // Corner name boards, painted on the grass beside the road.
    this.drawCornerBoard(ctx, 'HAIRPIN', 0.30, 1);
    this.drawCornerBoard(ctx, 'S-BEND', 0.52, -1);
    this.drawCornerBoard(ctx, 'EMBER BOWL', 0.72, 1);
  }

  traceOutline(ctx, half) {
    const s = TRACK.samples;
    const n = s.length;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = s[i % n];
      const x = p.x + p.nx * half;
      const y = p.y + p.ny * half;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = n; i >= 0; i--) {
      const p = s[i % n];
      ctx.lineTo(p.x - p.nx * half, p.y - p.ny * half);
    }
    ctx.closePath();
  }

  traceEdge(ctx, half, side) {
    const s = TRACK.samples;
    const n = s.length;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = s[i % n];
      const x = p.x + p.nx * half * side;
      const y = p.y + p.ny * half * side;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }

  drawCornerBoard(ctx, text, progress, side) {
    const idx = Math.floor(progress * TRACK.samples.length) % TRACK.samples.length;
    const p = TRACK.samples[idx];
    const x = p.x + p.nx * (TRACK.halfWidth + 70) * side;
    const y = p.y + p.ny * (TRACK.halfWidth + 70) * side;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(10,12,16,0.85)';
    ctx.fillRect(-52, -16, 104, 32);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    ctx.strokeRect(-52, -16, 104, 32);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }

  drawSkidMarks(ctx) {
    ctx.strokeStyle = 'rgba(12,12,14,0.55)';
    ctx.lineWidth = 4;
    for (const m of this.skidMarks) {
      ctx.globalAlpha = Math.max(0, m.life) * 0.7;
      ctx.beginPath();
      ctx.moveTo(m.x - Math.cos(m.angle) * 8, m.y - Math.sin(m.angle) * 8);
      ctx.lineTo(m.x + Math.cos(m.angle) * 8, m.y + Math.sin(m.angle) * 8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(220,220,220,${p.life * 0.5})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 + (1 - p.life) * 14, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255,190,60,${p.life})`;
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
    }
  }

  drawCar(ctx, car) {
    const t = car.tuning;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle + (car.spin || 0) * 0.12);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 26, 13, 0, 0, TAU);
    ctx.fill();
    // Body: a wedge silhouette, each car its own colour.
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(12, -11);
    ctx.lineTo(-20, -12);
    ctx.lineTo(-26, -6);
    ctx.lineTo(-26, 6);
    ctx.lineTo(-20, 12);
    ctx.lineTo(12, 11);
    ctx.closePath();
    ctx.fill();
    // Cockpit and nose stripe.
    ctx.fillStyle = '#14181d';
    ctx.beginPath();
    ctx.ellipse(2, 0, 9, 7, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = t.accent;
    ctx.fillRect(14, -2, 10, 4);
    // Wheels.
    ctx.fillStyle = '#0b0d0f';
    for (const [wx, wy] of [[16, -12], [16, 12], [-16, -12], [-16, 12]]) {
      ctx.fillRect(wx - 5, wy - 3, 10, 6);
    }
    // Drift smoke puffs from the rear wheels.
    if (car.drifting && Math.random() < 0.6) {
      this.addParticle(car.x - Math.cos(car.angle) * 22, car.y - Math.sin(car.angle) * 22, 'smoke');
    }
    ctx.restore();
    // Name tag above the car, in world space so it tracks the car.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t.name.toUpperCase(), car.x, car.y - 34);
  }

  /** HUD: lap, speed, position, clock, minimap, buttons. Never over the road. */
  drawHud(state) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    this.buttons = [];
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap counter and race clock.
    this.panel(ctx, 16, 14, 250, 84);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${Math.min(state.lap, 3)}/3`, 32, 48);
    ctx.fillStyle = '#e8edf2';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(this.formatTime(state.raceTimeMs), 32, 74);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`BEST ${state.bestLapMs ? this.formatTime(state.bestLapMs) : '--:--.---'}`, 150, 74);

    // Top-centre: position.
    this.panel(ctx, W / 2 - 80, 14, 160, 58);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.positionText, W / 2, 56);

    // Top-right: minimap.
    const mapW = 210;
    const mapH = 130;
    const mapX = W - mapW - 16;
    const mapY = 14;
    this.panel(ctx, mapX, mapY, mapW, mapH);
    this.drawMinimap(ctx, mapX + 10, mapY + 10, mapW - 20, mapH - 20, state.cars);

    // Bottom-right: big speed readout.
    this.panel(ctx, W - 216, H - 96, 200, 82);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(Math.abs(state.player.speed) * 0.32)}`, W - 66, H - 40);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('km/h', W - 30, H - 40);
    // Speed bar under the number.
    const barW = 168;
    const frac = Math.min(1, Math.abs(state.player.speed) / 620);
    ctx.fillStyle = '#22282e';
    ctx.fillRect(W - 200, H - 30, barW, 8);
    ctx.fillStyle = frac > 0.8 ? '#ff7a1a' : '#ffd23f';
    ctx.fillRect(W - 200, H - 30, barW * frac, 8);

    // Bottom-left: controls + mute button.
    ctx.fillStyle = 'rgba(10,12,16,0.72)';
    ctx.fillRect(16, H - 66, 400, 52);
    ctx.fillStyle = '#c8d0d8';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('W / Up accelerate    S / Down brake    A D steer', 30, H - 44);
    ctx.fillText('Space handbrake drift    R restart    P pause    M mute', 30, H - 24);
    this.drawButton(ctx, W - 216, H - 160, 200, 40, state.muted ? 'SOUND: OFF (M)' : 'SOUND: ON (M)', 'mute');

    if (state.message) {
      ctx.fillStyle = '#ffd23f';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.message, W / 2, 120);
    }
  }

  drawMinimap(ctx, x, y, w, h, cars) {
    const scaleX = w / (TRACK.maxX - TRACK.minX);
    const scaleY = h / (TRACK.maxY - TRACK.minY);
    const scale = Math.min(scaleX, scaleY);
    const ox = x + (w - (TRACK.maxX - TRACK.minX) * scale) / 2;
    const oy = y + (h - (TRACK.maxY - TRACK.minY) * scale) / 2;
    const px = (wx) => ox + (wx - TRACK.minX) * scale;
    const py = (wy) => oy + (wy - TRACK.minY) * scale;
    ctx.strokeStyle = '#5b6470';
    ctx.lineWidth = 5;
    ctx.beginPath();
    TRACK.samples.forEach((s, i) => {
      if (i === 0) ctx.moveTo(px(s.x), py(s.y)); else ctx.lineTo(px(s.x), py(s.y));
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car.tuning.color;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), car.tuningKey === 'ember' ? 6 : 4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(10,12,16,0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
  }

  drawButton(ctx, x, y, w, h, label, id) {
    this.panel(ctx, x, y, w, h);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2 + 5);
    this.buttons.push({ x, y, w, h, id });
  }

  buttonAt(x, y) {
    for (const b of this.buttons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
    }
    return null;
  }

  drawCountdown(count) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const cx = W / 2;
    const cy = 190;
    for (let i = 0; i < 3; i++) {
      // Light i lights up when the count reaches 3 - i: at "3" one light,
      // at "2" two lights, at "1" all three, then GO.
      const lit = count === 'GO' || i <= (3 - count);
      ctx.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(cx - 70 + i * 70, cy, 26, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(count === 'GO' ? 'GO!' : String(count), cx, cy + 84);
  }

  drawTitle() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = 'rgba(8,10,14,0.78)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff7a1a';
    ctx.font = 'bold 72px system-ui, sans-serif';
    ctx.fillText('EMBER CIRCUIT', W / 2, H / 2 - 110);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('3 laps. 4 cars. One hairpin that punishes late braking.', W / 2, H / 2 - 64);
    ctx.fillStyle = '#e8edf2';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('W / Up to accelerate — S / Down to brake — A D to steer — Space to drift', W / 2, H / 2 - 24);
    ctx.fillText('Brake early into the Hairpin, carry speed through the Ember Bowl.', W / 2, H / 2 + 6);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('Beat Violet, Teal and Crimson. First across the line after 3 laps wins.', W / 2, H / 2 + 40);
    this.drawButton(ctx, W / 2 - 130, H / 2 + 70, 260, 56, 'START RACE  (Enter)', 'start');
  }

  drawFinish(result) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = 'rgba(8,10,14,0.82)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = result.won ? '#ffd23f' : '#e8edf2';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText(result.won ? 'YOU WIN THE EMBER CIRCUIT' : `FINISHED ${result.positionText}`, W / 2, H / 2 - 90);
    ctx.fillStyle = '#e8edf2';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(`Race time ${this.formatTime(result.raceTimeMs)}   Best lap ${this.formatTime(result.bestLapMs)}`, W / 2, H / 2 - 40);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = '16px system-ui, sans-serif';
    result.standings.forEach((line, i) => {
      ctx.fillText(line, W / 2, H / 2 + 6 + i * 26);
    });
    this.drawButton(ctx, W / 2 - 130, H / 2 + 150, 260, 56, 'RACE AGAIN  (R)', 'restart');
  }

  drawPaused() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = 'rgba(8,10,14,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('Press P to resume', W / 2, H / 2 + 36);
  }

  formatTime(ms) {
    if (!ms && ms !== 0) return '--:--.---';
    const total = Math.max(0, Math.floor(ms));
    const minutes = Math.floor(total / 60000);
    const seconds = Math.floor((total % 60000) / 1000);
    const millis = total % 1000;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  }
}
