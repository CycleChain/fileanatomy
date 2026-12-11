// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
// Free to use, change and share under the Apache License 2.0: keep this notice and credit CycleChain.
//
// A rotating tesseract drawn with digits: each vertex is the hex digit of its index (0-F),
// each edge a stream of bits flowing between two vertices one bit apart; edges along w carry hex.
// Mirrors geometry.ts (project) and tesseract.vert; one instance per digit, four vertices per quad.

struct U { a: vec4f, angles: vec4f, ink: vec4f, acc: vec4f } // a = time, aspect, glyph size, unused
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;

const GPE = 6.0; // digits per edge, as GLYPHS_PER_EDGE
const D4 = 3.0;
const D3 = 4.5;
const SCALE = 5.6;

struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec4f }

fn corner(v: f32) -> vec4f {
  let i = u32(v + 0.5);
  return vec4f(select(-1.0, 1.0, (i & 1u) != 0u), select(-1.0, 1.0, (i & 2u) != 0u), select(-1.0, 1.0, (i & 4u) != 0u), select(-1.0, 1.0, (i & 8u) != 0u));
}

fn rot(a: f32) -> mat2x2f { let c = cos(a); let s = sin(a); return mat2x2f(c, s, -s, c); }

fn hash(x: u32) -> u32 {
  var h = x * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @location(0) inst: vec4f) -> V {
  let isVertex = inst.z < 0.0;
  var p = mix(corner(inst.x), corner(inst.y), max(inst.z, 0.0));
  var q = rot(u.angles.x) * p.xw; p.x = q.x; p.w = q.y;
  q = rot(u.angles.y) * p.yz; p.y = q.x; p.z = q.y;
  q = rot(u.angles.z) * p.zw; p.z = q.x; p.w = q.y;
  q = rot(u.angles.w) * p.xy; p.x = q.x; p.y = q.y;
  let k4 = 1.0 / (D4 - p.w * 0.5);
  let k3 = 1.0 / (D3 - p.z * k4);
  let depth = k4 * k3 * D4 * D3;
  let centre = p.xy * k4 * k3 * SCALE;

  var glyph: u32;
  var col: vec4f;
  if (isVertex) {
    glyph = u32(inst.x + 0.5);
    col = u.acc;
  } else {
    // the digit in slot g at step s is the edge's value g - s: the stream flows from a to b
    let edge = u32(inst.w / GPE);
    let g = i32(inst.w - f32(edge) * GPE);
    let s = i32(floor(u.a.x * 1.5));
    let h = hash(edge * 64u + u32(g - s + 4096));
    let wEdge = (u32(inst.x + 0.5) ^ u32(inst.y + 0.5)) == 8u;
    glyph = select(h & 1u, h & 15u, wEdge);
    col = u.ink * (0.25 + 0.75 * clamp((depth - 0.7) / 0.9, 0.0, 1.0));
  }

  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  let size = u.a.z * depth * select(1.0, 1.45, isVertex);
  var o: V;
  // fit the square scene into the canvas: shrink x on wide canvases, y on tall ones
  let fit = vec2f(min(1.0, 1.0 / u.a.y), min(1.0, u.a.y));
  o.pos = vec4f((centre + (c - 0.5) * size) * fit, 0.0, 1.0);
  o.uv = vec2f((f32(glyph) + c.x) / 16.0, 1.0 - c.y);
  o.col = col;
  return o;
}

@fragment
fn fs(i: V) -> @location(0) vec4f {
  let a = textureSample(atlas, smp, i.uv).a * i.col.a;
  return vec4f(i.col.rgb * a, a); // premultiplied
}
