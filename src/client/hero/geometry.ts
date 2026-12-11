// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
// The tesseract's shape and the projection the shaders mirror (tesseract.wgsl, tesseract.vert).

/** Digits drawn along each edge between its two vertex digits. */
export const GLYPHS_PER_EDGE = 6;
/** Distance of the 4D and the 3D eye from the centre; SCALE fits the result in clip space. */
export const D4 = 3;
export const D3 = 4.5;
export const SCALE = 5.6;

/** Vertex v of the unit tesseract: bit i of v picks -1 or +1 on axis i (x, y, z, w). */
const corner = (v: number) => [0, 1, 2, 3].map((i) => ((v >> i) & 1 ? 1 : -1));

/** The 32 edges: every pair of vertices whose indices differ in one bit. */
export const EDGES: [number, number][] = [];
for (let a = 0; a < 16; a++) for (let bit = 1; bit < 16; bit <<= 1) if (!(a & bit)) EDGES.push([a, a | bit]);

/**
 * Per-instance data, 4 floats each: vertex a, vertex b, position t along the edge, seed.
 * Edge digits first (t strictly between 0 and 1), then one digit per vertex with t = -1, naming its index 0-F.
 */
export function instances(): Float32Array {
  const out = new Float32Array((EDGES.length * GLYPHS_PER_EDGE + 16) * 4);
  let o = 0;
  EDGES.forEach(([a, b], e) => {
    for (let g = 0; g < GLYPHS_PER_EDGE; g++) out.set([a, b, (g + 1) / (GLYPHS_PER_EDGE + 1), e * GLYPHS_PER_EDGE + g], (o += 4) - 4);
  });
  for (let v = 0; v < 16; v++) out.set([v, v, -1, v], (o += 4) - 4);
  return out;
}

const rot = (p: number[], i: number, j: number, a: number) => {
  const c = Math.cos(a), s = Math.sin(a), x = p[i]!, y = p[j]!;
  p[i] = c * x - s * y;
  p[j] = s * x + c * y;
};

/** Rotates vertex v in the xw, yz, zw and xy planes and projects 4D to 3D to 2D: [x, y, depth]. */
export function project(v: number, angles: [number, number, number, number]): [number, number, number] {
  const p = corner(v);
  rot(p, 0, 3, angles[0]);
  rot(p, 1, 2, angles[1]);
  rot(p, 2, 3, angles[2]);
  rot(p, 0, 1, angles[3]);
  const k4 = 1 / (D4 - p[3]! * 0.5);
  const k3 = 1 / (D3 - p[2]! * k4);
  // depth is 1 at the centre, above 1 nearer the eye
  return [p[0]! * k4 * k3 * SCALE, p[1]! * k4 * k3 * SCALE, k4 * k3 * D4 * D3];
}
