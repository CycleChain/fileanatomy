import { expect, test } from 'bun:test';
import { EDGES, GLYPHS_PER_EDGE, instances, project } from '../src/client/hero/geometry';
import { homePage } from '../src/site/page';

test('the tesseract has 16 vertices and 32 edges, each joining vertices one bit apart', () => {
  expect(EDGES.length).toBe(32);
  const degree = new Array(16).fill(0);
  for (const [a, b] of EDGES) {
    expect(a < b).toBe(true);
    expect([1, 2, 4, 8]).toContain(a ^ b);
    degree[a]++;
    degree[b]++;
  }
  expect(degree.every((d) => d === 4)).toBe(true);
  expect(new Set(EDGES.map(([a, b]) => a * 16 + b)).size).toBe(32);
});

test('one instance per digit: GLYPHS_PER_EDGE along each edge plus one hex digit per vertex', () => {
  const d = instances();
  expect(d.length).toBe((32 * GLYPHS_PER_EDGE + 16) * 4);
  // vertex digits come last and name their own index 0-F
  for (let v = 0; v < 16; v++) {
    const o = (32 * GLYPHS_PER_EDGE + v) * 4;
    expect([d[o], d[o + 1], d[o + 2]]).toEqual([v, v, -1]);
  }
  // edge digits sit strictly between the two vertices
  for (let i = 0; i < 32 * GLYPHS_PER_EDGE; i++) expect(d[i * 4 + 2]! > 0 && d[i * 4 + 2]! < 1).toBe(true);
});

test('project() keeps the rotated tesseract on screen and in front of the camera', () => {
  for (const t of [0, 1.7, 40, 333]) {
    for (let v = 0; v < 16; v++) {
      const [x, y, depth] = project(v, [t * 0.11, t * 0.07, t * 0.05, t * 0.03]);
      expect(Math.abs(x)).toBeLessThan(1);
      expect(Math.abs(y)).toBeLessThan(1);
      expect(depth).toBeGreaterThan(0);
    }
  }
});

test('the shaders carry the CycleChain license header', async () => {
  for (const f of ['tesseract.wgsl', 'tesseract.vert', 'tesseract.frag']) {
    const src = await Bun.file(new URL(`../src/client/hero/${f}`, import.meta.url)).text();
    expect(src.startsWith('// SPDX-License-Identifier: Apache-2.0\n')).toBe(true);
    expect(src).toContain('Copyright (c) 2026 CycleChain');
    if (f !== 'tesseract.frag') expect(src).toMatch(new RegExp(`const (float )?GPE = ${GLYPHS_PER_EDGE}\\.0;`));
  }
});

test('the home hero has a decorative canvas after the heading, hidden from assistive tech', async () => {
  for (const lang of ['en', 'tr'] as const) {
    const html = await homePage(lang);
    expect(html).toMatch(/<canvas class="tess" aria-hidden="true"[^>]*><\/canvas>/);
    expect(html.indexOf('<h1>')).toBeLessThan(html.indexOf('<canvas class="tess"'));
    // chunks import "./main.js" with no query: the page must load that same URL, or main runs twice
    expect(html).toMatch(/<script type="module" src="[^"?]*assets\/main\.js">/);
  }
});
