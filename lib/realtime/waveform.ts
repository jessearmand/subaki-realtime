// The speaking waveform's shape: one travelling sine per frequency band, summed.
// Low bands draw long swells and high bands fine ripple, so the line follows the
// voice's pitch and tone while staying legible at the height of the soundbars.

/** Quieter than this (0..1 of the analyser's range) is room tone: draw it flat. */
const FLOOR = 0.3;
const ATTACK_S = 0.04;
const RELEASE_S = 0.14;
const POINT_GAP = 2;

/**
 * Each band's sine: cycles across the width, start (turns) and speed (turns/s).
 * The numbers are uneven on purpose. Evenly spaced cycles line up at one point
 * and cancel elsewhere, which draws a single bump instead of a wave.
 */
const SINES = [
  { cycles: 2.3, start: 0, speed: 0.7 },
  { cycles: 3.7, start: 0.37, speed: 1.1 },
  { cycles: 5.3, start: 0.81, speed: 0.9 },
  { cycles: 7.9, start: 0.19, speed: 1.6 },
  { cycles: 9.6, start: 0.58, speed: 1.3 },
  { cycles: 12.7, start: 0.93, speed: 2.1 },
  { cycles: 15.1, start: 0.44, speed: 1.8 },
  { cycles: 18.8, start: 0.07, speed: 2.6 },
];

export const WAVE_BANDS = SINES.length;

/** How tall one band's sine is drawn, for a band level of 0..1. */
export function bandGain(level: number, band: number): number {
  const above = Math.max(0, level - FLOOR) / (1 - FLOOR);
  return above / Math.sqrt(band + 1);
}

/** Ease `shown` toward `target` in place: quick to rise, slower to fall. */
export function easeBands(shown: Float32Array, target: Float32Array, dt: number): void {
  for (let b = 0; b < shown.length; b++) {
    const tau = target[b] > shown[b] ? ATTACK_S : RELEASE_S;
    shown[b] += (target[b] - shown[b]) * (1 - Math.exp(-dt / tau));
  }
}

/** Approximate bands from one 0..1 level, for engines whose audio can't be read. */
export function approximateBands(level: number, time: number, out: Float32Array): void {
  for (let b = 0; b < out.length; b++) {
    const drift = 0.75 + 0.25 * Math.sin(time * (2.1 + b * 0.9) + b * 1.7);
    out[b] = Math.min(1, FLOOR + level * drift * (1 - FLOOR));
  }
}

/** SVG path of the wave at `time` seconds. Flat at both ends, and when silent. */
export function wavePath(bands: Float32Array, time: number, width: number, height: number): string {
  const mid = height / 2;
  const reach = mid - 1; // keep the stroke inside the box
  const steps = Math.round(width / POINT_GAP);
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    let sum = 0;
    for (let b = 0; b < bands.length; b++) {
      const { cycles, start, speed } = SINES[b];
      sum += bandGain(bands[b], b) * Math.sin(2 * Math.PI * (cycles * x + start - speed * time));
    }
    // tanh bounds loud peaks without a hard clip.
    const y = mid - Math.tanh(sum) * Math.sqrt(Math.sin(Math.PI * x)) * reach;
    d += `${i ? "L" : "M"}${(x * width).toFixed(1)} ${y.toFixed(2)}`;
  }
  return d;
}
