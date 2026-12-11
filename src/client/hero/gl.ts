// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
import frag from './tesseract.frag' with { type: 'text' };
import vert from './tesseract.vert' with { type: 'text' };
import type { Draw } from './tesseract';

// some drivers want #version on the first line: the license comment stays in the source files
const body = (src: string) => src.slice(src.indexOf('#version'));

/** WebGL2 renderer, or null when the browser has none. */
export function webgl(canvas: HTMLCanvasElement, atlas: HTMLCanvasElement, data: Float32Array): Draw | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, body(src));
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.vertexAttribDivisor(0, 1);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const at = (n: string) => gl.getUniformLocation(prog, n);
  const [uA, uAngles, uInk, uAcc] = [at('uA'), at('uAngles'), at('uInk'), at('uAcc')];
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const count = data.length / 4;

  return Object.defineProperty((u: Float32Array) => {
    if (gl.isContextLost()) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4fv(uA, u.subarray(0, 4));
    gl.uniform4fv(uAngles, u.subarray(4, 8));
    gl.uniform4fv(uInk, u.subarray(8, 12));
    gl.uniform4fv(uAcc, u.subarray(12, 16));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    return true;
  }, 'name', { value: 'webgl2' });
}
