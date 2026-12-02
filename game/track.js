// track.js — Ember Circuit track definition, centreline spline, checkpoints and lap logic.
//
// The circuit is a closed loop built from hand-placed control points and sampled with a
// Catmull-Rom spline. Every sample knows its position, tangent, normal, curvature and
// distance along the lap, so the cars, the lap counter and the renderer all share one
// source of truth about where the road is.

export const TRACK_HALF_WIDTH = 56;
export const LAP_COUNT = 3;

// Control points of the Ember Circuit centreline (world units, y grows downwards).
// Shape: long start straight, a fast right kink, a hairpin, an S-bend, a sweeping
// left bowl and a tight final chicane back onto the straight.
const CONTROL_POINTS = [
  [300, 700], [700, 700], [1080, 660], [1420, 560], [1700, 380],
  [1860, 190], [1780, 60], [1560, 40], [1380, 160], [1290, 330],
  [1120, 420], [900, 380], [760, 220], [640, 90], [430, 80],
  [240, 160], [140, 330], [180, 520], [120, 680], [180, 820],
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const n = CONTROL_POINTS.length;
  const points = [];
  const stepsPerSegment = 34;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < stepsPerSegment; s++) {
      points.push(catmullRom(p0, p1, p2, p3, s / stepsPerSegment));
    }
  }
  // Tangents, normals, curvature and cumulative distance, from the raw points.
  const count = points.length;
  const samples = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const a = points[(i - 1 + count) % count];
    const b = points[(i + 1) % count];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const tangent = [dx / len, dy / len];
    const normal = [-tangent[1], tangent[0]];
    const prev = points[(i - 2 + count) % count];
    const next = points[(i + 2) % count];
    const turn = Math.atan2(next[1] - prev[1], next[0] - prev[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    const curvature = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    samples.push({
      x: points[i][0], y: points[i][1],
      tx: tangent[0], ty: tangent[1],
      nx: normal[0], ny: normal[1],
      curvature, distance: total,
    });
    total += Math.hypot(points[(i + 1) % count][0] - points[i][0], points[(i + 1) % count][1] - points[i][1]);
  }
  return { samples, length: total };
}

const { samples, length: trackLength } = buildSamples();

export const TRACK = {
  samples,
  length: trackLength,
  count: samples.length,
  halfWidth: TRACK_HALF_WIDTH,
  lapCount: LAP_COUNT,
  // World bounds, for the background and the minimap.
  minX: 40, minY: -20, maxX: 1960, maxY: 920,
};

/** Nearest sample index to a world point (coarse scan, then local refine). */
export function nearestSample(x, y, hint = 0) {
  const count = samples.length;
  let best = hint;
  let bestD = Infinity;
  // Scan every 8th sample first, then refine around the winner.
  for (let i = 0; i < count; i += 8) {
    const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  for (let k = -8; k <= 8; k++) {
    const i = (best + k + count) % count;
    const d = (samples[i].x - x) ** 2 + (samples[i].y - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Signed lateral offset of a point from the centreline at sample i. */
export function lateralOffset(x, y, i) {
  const s = samples[i];
  return (x - s.x) * s.nx + (y - s.y) * s.ny;
}

/** Progress along the lap, 0..1, for a point near the track. */
export function trackProgress(x, y, hint = 0) {
  const i = nearestSample(x, y, hint);
  return { index: i, progress: samples[i].distance / trackLength, lateral: lateralOffset(x, y, i) };
}

/** World position at a given lap progress and lateral offset. */
export function pointAt(progress, lateral = 0) {
  const d = ((progress % 1) + 1) % 1 * trackLength;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].distance <= d) lo = mid; else hi = mid - 1;
  }
  const s = samples[lo];
  return { x: s.x + s.nx * lateral, y: s.y + s.ny * lateral, angle: Math.atan2(s.ty, s.tx), index: lo };
}

/** Curvature a given distance ahead of a sample index (how sharp the road gets). */
export function curvatureAhead(index, aheadDistance) {
  const count = samples.length;
  const target = samples[index].distance + aheadDistance;
  let worst = 0;
  for (let k = 0; k < 40; k++) {
    const i = (index + Math.floor((aheadDistance * k) / 40 / trackLength * count) + count) % count;
    const s = samples[i];
    const d = (s.distance - samples[index].distance + trackLength) % trackLength;
    if (d > aheadDistance) break;
    worst = Math.max(worst, s.curvature);
  }
  return worst;
}

/**
 * LapTracker: watches one car cross the quarter checkpoints in order, then the
 * start/finish line. Crossing the line without the checkpoints does not count.
 */
export class LapTracker {
  constructor() {
    this.reset();
  }
  reset() {
    this.lap = 1;
    this.nextCheckpoint = 0;
    this.crossedLine = false;
    this.lapStartTime = 0;
    this.lastLapMs = 0;
    this.bestLapMs = 0;
    this.finished = false;
    this.finishTimeMs = 0;
  }
  update(progress, nowMs) {
    if (this.finished) return;
    const quarters = [0.25, 0.5, 0.75];
    if (this.nextCheckpoint < 3 && progress >= quarters[this.nextCheckpoint] && progress < 0.95) {
      this.nextCheckpoint++;
    }
    // Finish line: progress wrapped back near 0 after all checkpoints.
    if (this.nextCheckpoint === 3 && progress < 0.05) {
      this.nextCheckpoint = 0;
      const lapMs = nowMs - this.lapStartTime;
      this.lastLapMs = lapMs;
      if (lapMs > 0 && (this.bestLapMs === 0 || lapMs < this.bestLapMs)) this.bestLapMs = lapMs;
      this.lap++;
      this.lapStartTime = nowMs;
      if (this.lap > LAP_COUNT) {
        this.finished = true;
        this.finishTimeMs = nowMs;
      }
    }
  }
  start(nowMs) {
    this.lapStartTime = nowMs;
  }
}
