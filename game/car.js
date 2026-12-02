// car.js — car physics and the rival AI drivers.
//
// One model drives every car: a bicycle-ish arcade model with forward grip, lateral
// grip that breaks loose into a drift when you steer hard at speed, off-track drag,
// and a wall scrape that costs speed instead of stopping the car dead. The AI drivers
// share the same model and differ only in their tuning, so a rival that beats you
// does it on the same physics you drive.

import { TRACK, nearestSample, lateralOffset, pointAt, curvatureAhead } from './track.js';

const TAU = Math.PI * 2;

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export const CAR_TUNINGS = {
  // The player's car: balanced, forgiving at the limit.
  ember: { name: 'Ember', color: '#ff7a1a', accent: '#ffd23f', topSpeed: 620, accel: 430, brake: 760, grip: 5.2, steer: 2.9, driftGrip: 1.5 },
  // Rivals, each with a different character.
  violet: { name: 'Violet', color: '#8b5cf6', accent: '#c4b5fd', topSpeed: 636, accel: 400, brake: 720, grip: 5.6, steer: 2.7, driftGrip: 1.6 },
  teal: { name: 'Teal', color: '#14b8a6', accent: '#99f6e4', topSpeed: 612, accel: 460, brake: 800, grip: 5.0, steer: 3.1, driftGrip: 1.4 },
  crimson: { name: 'Crimson', color: '#e11d48', accent: '#fda4af', topSpeed: 628, accel: 420, brake: 740, grip: 5.4, steer: 2.8, driftGrip: 1.7 },
};

export class Car {
  constructor(tuningKey, startProgress, startLateral) {
    const tuning = CAR_TUNINGS[tuningKey];
    this.tuningKey = tuningKey;
    this.tuning = tuning;
    const spot = pointAt(startProgress, startLateral);
    this.x = spot.x;
    this.y = spot.y;
    this.angle = spot.angle;
    this.vx = 0;
    this.vy = 0;
    this.sampleIndex = spot.index;
    this.progress = startProgress;
    this.lateral = startLateral;
    this.speed = 0;          // signed forward speed, world units / s
    this.lateralSpeed = 0;   // sideways slip, world units / s
    this.drifting = false;
    this.scraping = false;
    this.offTrack = false;
    this.steerInput = 0;
    this.throttle = 0;
    this.brakeInput = 0;
    this.distanceDriven = 0;
    this.spin = 0;           // visual body roll / yaw flair while drifting
  }

  /** One physics step. dt in seconds. */
  step(dt, input) {
    const t = this.tuning;
    this.steerInput = input.steer;
    this.throttle = input.throttle;
    this.brakeInput = input.brake;

    const forwardX = Math.cos(this.angle);
    const forwardY = Math.sin(this.angle);
    const rightX = -forwardY;
    const rightY = forwardX;

    // Split velocity into forward and lateral parts.
    let forwardSpeed = this.vx * forwardX + this.vy * forwardY;
    let lateralSpeed = this.vx * rightX + this.vy * rightY;

    // Engine and brakes.
    if (input.throttle > 0) forwardSpeed += t.accel * input.throttle * dt;
    if (input.brake > 0) {
      const decel = t.brake * input.brake * dt;
      forwardSpeed -= Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), decel);
    }
    // Rolling drag and the top-speed ceiling.
    forwardSpeed -= forwardSpeed * 0.22 * dt;
    if (forwardSpeed > t.topSpeed) forwardSpeed = t.topSpeed;
    if (forwardSpeed < -140) forwardSpeed = -140;

    // Steering: sharper at low speed, lazier flat-out. Hard steering at speed
    // breaks the rear loose — that is the drift.
    const speedFactor = 1 / (1 + Math.abs(forwardSpeed) / 260);
    const steerRate = t.steer * speedFactor;
    const wantDrift = Math.abs(input.steer) > 0.55 && Math.abs(forwardSpeed) > 260;
    this.drifting = wantDrift;
    this.angle += input.steer * steerRate * dt * Math.sign(forwardSpeed || 1);
    this.spin += ((wantDrift ? input.steer * 0.35 : 0) - this.spin) * Math.min(1, dt * 6);

    // Lateral grip: strong on tarmac, weak while drifting, weaker off the road.
    const grip = (this.offTrack ? t.grip * 0.45 : t.grip) * (wantDrift ? t.driftGrip / t.grip : 1);
    lateralSpeed -= lateralSpeed * Math.min(1, grip * dt);
    // A drifting car keeps some sideways slide as smoke and speed loss.
    if (wantDrift) lateralSpeed += input.steer * 60 * dt;

    // Rebuild velocity and move.
    this.vx = forwardX * forwardSpeed + rightX * lateralSpeed;
    this.vy = forwardY * forwardSpeed + rightY * lateralSpeed;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.speed = forwardSpeed;
    this.lateralSpeed = lateralSpeed;
    this.distanceDriven += Math.abs(forwardSpeed) * dt;

    this.updateTrackState();
  }

  updateTrackState() {
    this.sampleIndex = nearestSample(this.x, this.y, this.sampleIndex);
    const s = TRACK.samples[this.sampleIndex];
    this.progress = s.distance / TRACK.length;
    this.lateral = lateralOffset(this.x, this.y, this.sampleIndex);
    const edge = TRACK.halfWidth - 8;
    this.offTrack = Math.abs(this.lateral) > edge;
    // Wall scrape: push the car back inside the barrier and bleed speed.
    const limit = TRACK.halfWidth + 4;
    this.scraping = false;
    if (Math.abs(this.lateral) > limit) {
      const push = Math.abs(this.lateral) - limit;
      const dir = Math.sign(this.lateral);
      this.x -= s.nx * dir * push;
      this.y -= s.ny * dir * push;
      const forwardX = Math.cos(this.angle);
      const forwardY = Math.sin(this.angle);
      const fSpeed = this.vx * forwardX + this.vy * forwardY;
      this.vx *= 0.92;
      this.vy *= 0.92;
      this.speed = fSpeed * 0.92;
      this.scraping = true;
      this.lateral = lateralOffset(this.x, this.y, this.sampleIndex);
      this.offTrack = Math.abs(this.lateral) > edge;
    }
    if (this.offTrack) {
      // Grass and gravel drag the car down hard.
      this.vx *= 0.985;
      this.vy *= 0.985;
      this.speed *= 0.985;
    }
  }
}

/**
 * AiDriver — steers a car around the racing line. It looks ahead to the curvature
 * coming up, brakes early for the hairpin, and carries speed through the sweepers.
 * Each rival gets its own look-ahead and braking nerve, so the field stays close
 * but the cars do not drive in a train.
 */
export class AiDriver {
  constructor(car, skill) {
    this.car = car;
    this.skill = skill; // 0..1: higher is braver and smoother
    this.targetSpeed = 0;
  }

  drive(dt) {
    const car = this.car;
    const lookAhead = 150 + car.speed * 0.55;
    const ahead = pointAt(car.progress + lookAhead / TRACK.length, 0);
    const dx = ahead.x - car.x;
    const dy = ahead.y - car.y;
    const targetAngle = Math.atan2(dy, dx);
    let steer = wrapAngle(targetAngle - car.angle) * 2.2;
    steer = Math.max(-1, Math.min(1, steer));

    // Brake early when the road ahead bends: the sharper the bend, the earlier.
    const curve = curvatureAhead(car.sampleIndex, 320);
    const cornerSpeed = 640 - Math.min(1, curve * 2.4) * 380;
    const nerve = 0.86 + this.skill * 0.14;
    const wantSpeed = Math.min(car.tuning.topSpeed * nerve, cornerSpeed * (0.92 + this.skill * 0.1));
    this.targetSpeed = wantSpeed;

    const throttle = car.speed < wantSpeed ? 1 : 0;
    const brake = car.speed > wantSpeed + 30 ? 1 : 0;
    // Small humanising wobble so rivals do not look glued to a rail.
    const wobble = Math.sin((car.distanceDriven * 0.01) + this.skill * 9) * 0.06;
    car.step(dt, { steer: steer + wobble, throttle, brake });
  }
}
