// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 CycleChain. File Anatomy (https://fileanatomy.com)
import wgsl from './tesseract.wgsl' with { type: 'text' };
import type { Draw } from './tesseract';

// shortcut: loose WebGPU types instead of @webgpu/types, add the package if this file grows
/* eslint-disable @typescript-eslint/no-explicit-any */
type GPU = any;

/** WebGPU renderer, or null when the browser has no usable adapter. */
export async function webgpu(canvas: HTMLCanvasElement, atlas: HTMLCanvasElement, data: Float32Array): Promise<Draw | null> {
  const gpu = (navigator as GPU).gpu;
  if (!gpu) return null;
  const adapter = await gpu.requestAdapter({ powerPreference: 'low-power' });
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext('webgpu') as GPU;
  if (!ctx) return null;
  const format = gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'premultiplied' });

  const B = (globalThis as GPU).GPUBufferUsage;
  const T = (globalThis as GPU).GPUTextureUsage;
  const inst = device.createBuffer({ size: data.byteLength, usage: B.VERTEX | B.COPY_DST });
  device.queue.writeBuffer(inst, 0, data);
  const ubuf = device.createBuffer({ size: 64, usage: B.UNIFORM | B.COPY_DST });
  const tex = device.createTexture({ size: [atlas.width, atlas.height], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
  device.queue.copyExternalImageToTexture({ source: atlas }, { texture: tex }, [atlas.width, atlas.height]);

  const module = device.createShaderModule({ code: wgsl });
  const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: blend, alpha: blend } }] },
    primitive: { topology: 'triangle-strip' },
  });
  const bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: ubuf } },
      { binding: 1, resource: tex.createView() },
      { binding: 2, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) },
    ],
  });
  const count = data.length / 4;
  let lost = false;
  void device.lost.then(() => (lost = true));
  // a validation error would otherwise repeat every frame: stop drawing instead
  device.addEventListener('uncapturederror', (e: GPU) => {
    lost = true;
    console.warn('tesseract: WebGPU stopped', e.error?.message);
  });

  return Object.defineProperty((u: Float32Array) => {
    if (lost) return false;
    device.queue.writeBuffer(ubuf, 0, u);
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.setVertexBuffer(0, inst);
    pass.draw(4, count);
    pass.end();
    device.queue.submit([enc.finish()]);
    return true;
  }, 'name', { value: 'webgpu' });
}
