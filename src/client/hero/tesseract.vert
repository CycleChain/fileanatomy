// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
// Free to use, change and share under the Apache License 2.0: keep this notice and credit CycleChain.
//
// WebGL2 twin of tesseract.wgsl: a rotating tesseract drawn with digits, one instance per digit.
#version 300 es
precision highp float;
precision highp int;

uniform vec4 uA; // time, aspect, glyph size, unused
uniform vec4 uAngles;
uniform vec4 uInk;
uniform vec4 uAcc;
layout(location = 0) in vec4 inst;
out vec2 vUv;
out vec4 vCol;

const float GPE = 6.0; // digits per edge, as GLYPHS_PER_EDGE
const float D4 = 3.0;
const float D3 = 4.5;
const float SCALE = 5.6;

vec4 corner(float v) {
  uint i = uint(v + 0.5);
  return vec4((i & 1u) != 0u ? 1.0 : -1.0, (i & 2u) != 0u ? 1.0 : -1.0, (i & 4u) != 0u ? 1.0 : -1.0, (i & 8u) != 0u ? 1.0 : -1.0);
}

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

uint hash(uint x) {
  uint h = x * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return (h >> 22u) ^ h;
}

void main() {
  bool isVertex = inst.z < 0.0;
  vec4 p = mix(corner(inst.x), corner(inst.y), max(inst.z, 0.0));
  p.xw = rot(uAngles.x) * p.xw;
  p.yz = rot(uAngles.y) * p.yz;
  p.zw = rot(uAngles.z) * p.zw;
  p.xy = rot(uAngles.w) * p.xy;
  float k4 = 1.0 / (D4 - p.w * 0.5);
  float k3 = 1.0 / (D3 - p.z * k4);
  float depth = k4 * k3 * D4 * D3;
  vec2 centre = p.xy * k4 * k3 * SCALE;

  uint glyph;
  if (isVertex) {
    glyph = uint(inst.x + 0.5);
    vCol = uAcc;
  } else {
    // the digit in slot g at step s is the edge's value g - s: the stream flows from a to b
    uint edge = uint(inst.w / GPE);
    int g = int(inst.w - float(edge) * GPE);
    int s = int(floor(uA.x * 1.5));
    uint h = hash(edge * 64u + uint(g - s + 4096));
    bool wEdge = (uint(inst.x + 0.5) ^ uint(inst.y + 0.5)) == 8u;
    glyph = wEdge ? (h & 15u) : (h & 1u);
    vCol = uInk * (0.25 + 0.75 * clamp((depth - 0.7) / 0.9, 0.0, 1.0));
  }

  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float size = uA.z * depth * (isVertex ? 1.45 : 1.0);
  // fit the square scene into the canvas: shrink x on wide canvases, y on tall ones
  vec2 fit = vec2(min(1.0, 1.0 / uA.y), min(1.0, uA.y));
  gl_Position = vec4((centre + (c - 0.5) * size) * fit, 0.0, 1.0);
  vUv = vec2((float(glyph) + c.x) / 16.0, 1.0 - c.y);
}
