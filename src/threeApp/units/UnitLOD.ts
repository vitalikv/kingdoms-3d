import type { Unit } from './Unit.ts';

// Project a 1.8 m extent perpendicular to the view direction. A vertical line
// through the model alone would disappear when the camera looks straight down.
export function detailLevel(pixels: number, previous: Unit['lod']): 0 | 1 | 2 {
  if (pixels >= (previous === 0 ? 90 : 104)) return 0;
  if (pixels >= (previous === 2 ? 31 : 26)) return 1;
  return 2;
}

export function poseRows(base: number, phase: number, weight: number, out: Float32Array, offset: number) {
  const sample = phase * 24;
  if (weight < 1) {
    out[offset] = base;
    out[offset + 1] = base + 1 + Math.round(sample) % 24;
    out[offset + 2] = weight;
  } else {
    out[offset] = base + 1 + Math.floor(sample);
    out[offset + 1] = base + 1 + (Math.floor(sample) + 1) % 24;
    out[offset + 2] = sample % 1;
  }
}
