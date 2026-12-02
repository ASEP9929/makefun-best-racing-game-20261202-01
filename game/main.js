// main.js — Ember Circuit game loop, race state and screenshot hooks.
//
// States: title -> countdown -> racing -> finished. The loop steps the player
// car and the three AI rivals on the same physics, updates lap trackers, works
// out race positions from laps + track progress, and renders the world and HUD.
// `?shot=` presets a moment of the race (start / corner / lap2 / finish) so the
// screenshots show the real game at different moments, with no editing.

import { TRACK, LapTracker, pointAt } from './track.js';
import { Car, AiDriver } from './car.js';
import { Renderer } from './render.js';
import { RaceAudio } from './audio.js';
import { RaceInput } from './input.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const input = new RaceInput(canvas);
const audio = new RaceAudio();

const RIVALS = [
  { key: 'violet', skill: 0.92, lateral: -26 },
  { key: 'teal', skill: 0.78, lateral: 26 },
  { key: 'crimson', skill: 0.85, lateral: -8 },
];

const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot') || '';

let state = 'title';
let cars = [];
let drivers = [];
let player = null;
let playerLap = new LapTracker();
let rivalLaps = [];
let raceStartMs = 0;
let raceTimeMs = 0;
let countdownValue = 3;
let countdownAt = 0;
let paused = false;
let message = '';
let messageUntil = 0;
let finishResult = null;
let muted = false;
let shotDriver = null; // AI drives the player car in screenshot presets only.
let shotFrozen = false; // Freeze the race at the line for the finish screenshot.
let lastFrame = performance.now();

function gridSpot(index) {
  // Staggered grid: two rows behind the start line.
  const row = Math.floor(index / 2);
  const side = index % 2 === 0 ? -24 : 24;
  return { progress: 0.985 - row * 0.012, lateral: side };
}

function buildGrid() {
  cars = [];
  drivers = [];
  rivalLaps = [];
  const playerSpot = gridSpot(0);
  player = new Car('ember', playerSpot.progress, playerSpot.lateral);
  cars.push(player);
  RIVALS.forEach((rival, i) => {
    const spot = gridSpot(i + 1);
    const car = new Car(rival.key, spot.progress, spot.lateral);
    cars.push(car);
    drivers.push(new AiDriver(car, rival.skill));
    rivalLaps.push(new LapTracker());
  });
  playerLap = new LapTracker();
  finishResult = null;
  raceTimeMs = 0;
}

function startCountdown() {
  buildGrid();
  state = 'countdown';
  countdownValue = 3;
  countdownAt = performance.now();
  audio.ensure();
  audio.startMusic();
  audio.countdownBeep(false);
}

function beginRace() {
  state = 'racing';
  raceStartMs = performance.now();
  playerLap.start(raceStartMs);
  rivalLaps.forEach((lap) => lap.start(raceStartMs));
  audio.countdownBeep(true);
}

function racePositionOf(car, lapTracker) {
  // Sort key: laps completed, then progress along the current lap.
  return (lapTracker.lap - 1) * 10 + car.progress + (lapTracker.finished ? 10 : 0);
}

function positionText() {
  const order = cars
    .map((car, i) => ({ i, score: racePositionOf(car, i === 0 ? playerLap : rivalLaps[i - 1]) }))
    .sort((a, b) => b.score - a.score);
  const place = order.findIndex((o) => o.i === 0) + 1;
  const suffix = ['1st', '2nd', '3rd', '4th'][place - 1];
  return `${suffix} / 4`;
}

function finishRace() {
  state = 'finished';
  const order = cars
    .map((car, i) => ({
      name: car.tuning.name,
      score: racePositionOf(car, i === 0 ? playerLap : rivalLaps[i - 1]),
      time: i === 0 ? raceTimeMs : null,
    }))
    .sort((a, b) => b.score - a.score);
  const place = order.findIndex((o) => o.name === 'Ember') + 1;
  finishResult = {
    won: place === 1,
    positionText: ['1st', '2nd', '3rd', '4th'][place - 1],
    raceTimeMs,
    bestLapMs: playerLap.bestLapMs,
    standings: order.map((o, i) => `${i + 1}. ${o.name}${o.time ? ` — ${renderer.formatTime(o.time)}` : ''}`),
  };
  audio.finishFanfare();
  audio.stopMusic();
}

function showMessage(text, ms = 1600) {
  message = text;
  messageUntil = performance.now() + ms;
}

function step(dt) {
  if (state === 'countdown') {
    const elapsed = performance.now() - countdownAt;
    const stepIndex = Math.floor(elapsed / 750);
    if (stepIndex !== 3 - countdownValue && stepIndex < 3) {
      countdownValue = 3 - stepIndex;
      audio.countdownBeep(false);
    }
    if (elapsed >= 2250) beginRace();
    return;
  }
  if (state !== 'racing') return;

  raceTimeMs = performance.now() - raceStartMs;

  // Player.
  if (shotDriver) {
    // Screenshot presets: the player car drives itself so the shot shows the
    // race at speed instead of a parked car.
    shotDriver.drive(dt);
  } else {
    const drive = input.drive();
    player.step(dt, drive);
  }
  if (player.drifting) {
    renderer.addSkidMark(player.x - Math.cos(player.angle) * 20, player.y - Math.sin(player.angle) * 20, player.angle);
  }
  if (player.scraping && Math.random() < 0.5) {
    renderer.addParticle(player.x, player.y, 'spark');
    audio.scrapeTick();
  }

  // Rivals.
  drivers.forEach((driver) => driver.drive(dt));

  // Laps.
  const prevLap = playerLap.lap;
  playerLap.update(player.progress, raceTimeMs);
  if (playerLap.lap !== prevLap) {
    if (playerLap.finished) {
      finishRace();
      return;
    }
    showMessage(playerLap.lap === 2 ? 'LAP 2 — keep it clean' : 'FINAL LAP — bring it home');
    audio.checkpointChime();
  }
  rivalLaps.forEach((lap, i) => lap.update(cars[i + 1].progress, raceTimeMs));

  audio.update(player.speed, player.drifting, player.scraping, true);
}

function handleClicks() {
  for (const click of input.consumeClicks()) {
    audio.ensure();
    const button = renderer.buttonAt(click.x, click.y);
    if (button === 'mute') {
      muted = audio.toggleMute();
      continue;
    }
    if (state === 'title' && button === 'start') startCountdown();
    else if (state === 'finished' && button === 'restart') startCountdown();
    else if (state === 'title') startCountdown();
  }
  if (input.wasPressed('enter') && state === 'title') startCountdown();
  if (input.wasPressed('r') && (state === 'racing' || state === 'finished')) startCountdown();
  if (input.wasPressed('p') && state === 'racing') paused = !paused;
  if (input.wasPressed('m')) muted = audio.toggleMute();
}

function render() {
  renderer.resizeToWindow();
  if (state === 'title') {
    renderer.drawWorld(player, cars, raceTimeMs);
    renderer.drawTitle();
    return;
  }
  renderer.drawWorld(player, cars, raceTimeMs);
  if (state === 'countdown') {
    renderer.drawCountdown(countdownValue);
  }
  renderer.drawHud({
    lap: playerLap.lap,
    raceTimeMs,
    bestLapMs: playerLap.bestLapMs,
    positionText: positionText(),
    player,
    cars,
    muted,
    message: performance.now() < messageUntil ? message : '',
  });
  if (state === 'finished' && finishResult) renderer.drawFinish(finishResult);
  if (paused) renderer.drawPaused();
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  handleClicks();
  if (!paused && !shotFrozen) {
    step(dt);
    renderer.updateParticles(dt);
  }
  render();
  input.endFrame();
  requestAnimationFrame(frame);
}

// ---- screenshot presets: jump the live game to a real moment ----
// ?shot=start  — on the grid under the countdown lights
// ?shot=corner — mid-drift through the Hairpin on lap 1
// ?shot=lap2   — racing down the back straight on lap 2
// ?shot=finish — crossing the line to win lap 3
function applyShotPreset() {
  if (!shotMode) return;
  buildGrid();
  if (shotMode === 'start') {
    state = 'countdown';
    countdownValue = 2;
    countdownAt = performance.now() - 800;
    audio.ensure();
    return;
  }
  state = 'racing';
  raceStartMs = performance.now() - 1000;
  playerLap.start(raceStartMs);
  rivalLaps.forEach((lap) => lap.start(raceStartMs));
  shotDriver = new AiDriver(player, 0.9);
  if (shotMode === 'corner') {
    // Place the field mid-Hairpin, player drifting, lap 1.
    const spot = pointAt(0.30, 6);
    player.x = spot.x; player.y = spot.y; player.angle = spot.angle + 0.25;
    player.vx = Math.cos(player.angle) * 420; player.vy = Math.sin(player.angle) * 420;
    player.drifting = true;
    cars.forEach((car, i) => {
      if (i === 0) return;
      const s = pointAt(0.30 - (i + 1) * 0.012, i % 2 === 0 ? -24 : 24);
      car.x = s.x; car.y = s.y; car.angle = s.angle;
      car.vx = Math.cos(s.angle) * 380; car.vy = Math.sin(s.angle) * 380;
    });
    raceTimeMs = 41230;
  } else if (shotMode === 'lap2') {
    const spot = pointAt(0.62, -10);
    player.x = spot.x; player.y = spot.y; player.angle = spot.angle;
    player.vx = Math.cos(spot.angle) * 590; player.vy = Math.sin(spot.angle) * 590;
    playerLap.lap = 2;
    playerLap.nextCheckpoint = 2;
    playerLap.bestLapMs = 87240;
    playerLap.lapStartTime = performance.now() - 21000;
    raceTimeMs = 108240;
    cars.forEach((car, i) => {
      if (i === 0) return;
      const s = pointAt(0.62 - (i + 1) * 0.02, i % 2 === 0 ? -24 : 24);
      car.x = s.x; car.y = s.y; car.angle = s.angle;
      car.vx = Math.cos(s.angle) * 560; car.vy = Math.sin(s.angle) * 560;
      rivalLaps[i - 1].lap = 2;
      rivalLaps[i - 1].nextCheckpoint = 2;
    });
  } else if (shotMode === 'finish') {
    // Freeze the field a car-length before the chequered line on lap 3: the
    // screenshot shows the finish line, the cars and the HUD at racing speed.
    shotFrozen = true;
    const spot = pointAt(0.995, 0);
    player.x = spot.x; player.y = spot.y; player.angle = spot.angle;
    player.vx = Math.cos(spot.angle) * 600; player.vy = Math.sin(spot.angle) * 600;
    player.speed = 600;
    playerLap.lap = 3;
    playerLap.nextCheckpoint = 3;
    playerLap.bestLapMs = 84110;
    playerLap.lapStartTime = performance.now() - 78000;
    raceTimeMs = 251300;
    cars.forEach((car, i) => {
      if (i === 0) return;
      const s = pointAt(0.995 - (i + 1) * 0.015, i % 2 === 0 ? -24 : 24);
      car.x = s.x; car.y = s.y; car.angle = s.angle;
      car.vx = Math.cos(s.angle) * 570; car.vy = Math.sin(s.angle) * 570;
      car.speed = 570;
      rivalLaps[i - 1].lap = 3;
      rivalLaps[i - 1].nextCheckpoint = 3;
    });
    showMessage('FINAL LAP — bring it home', 4000);
  }
  // Warm the camera onto the player before the first screenshot frame.
  renderer.cameraX = player.x;
  renderer.cameraY = player.y;
}

buildGrid();
applyShotPreset();
requestAnimationFrame(frame);
