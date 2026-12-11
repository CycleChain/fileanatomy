// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
// Free to use, change and share under the Apache License 2.0: keep this notice and credit CycleChain.
#version 300 es
precision mediump float;

uniform sampler2D uAtlas;
in vec2 vUv;
in vec4 vCol;
out vec4 color;

void main() {
  float a = texture(uAtlas, vUv).a * vCol.a;
  color = vec4(vCol.rgb * a, a); // premultiplied
}
