import { describe, expect, test } from 'bun:test';
import { svg, svgMatch } from '../../src/formats/svg';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const enc = (s: string) => new TextEncoder().encode(s);

describe('svg', () => {
  test('sample: prolog, root attributes, one region per top-level element', async () => {
    const b = await load('svg/sample.svg');
    expect(svgMatch(b)).toBe(true);
    const m = run(svg, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'XML declaration')?.val).toBe('<?xml version="1.0" encoding="UTF-8"?>');
    expect(field(m, 'Comment')?.val).toBe('Sample made for File Anatomy');
    expect(field(m, 'Root element')?.val).toBe('<svg');
    expect(field(m, 'xmlns')?.val).toBe('http://www.w3.org/2000/svg');
    expect(field(m, 'viewBox')?.val).toBe('0 0 64 48');
    expect(field(m, 'width')?.val).toBe('64');
    expect(m.groups.map((g) => g.name)).toEqual(['Prolog', 'Root <svg> element', '<title>', '<defs>', '<rect>', '<circle>', '<text>', 'End of document']);
    expect(m.fields.find((f) => f.name === 'Text' && f.val === 'FA')).toBeDefined();
  });

  test('BOM, DOCTYPE with internal subset, CDATA, quoted > and a prefixed root', () => {
    const src = '﻿<!DOCTYPE svg [ <!ENTITY a "b"> ]>\n<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:style><![CDATA[a>b{}]]></svg:style><svg:text title="1 > 0">x</svg:text></svg:svg>';
    const b = enc(src);
    expect(svgMatch(b)).toBe(false); // prefixed roots are rare; the matcher looks for <svg
    const m = run(svg, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Byte order mark')?.val).toBe('EF BB BF');
    expect(field(m, 'Document type')?.val).toContain('ENTITY');
    expect(field(m, 'CDATA')?.val).toBe('a>b{}');
    expect(field(m, '<svg:text>')?.val).toContain('title="1 > 0"');
  });

  test('matcher: prolog forms and other files', async () => {
    expect(svgMatch(enc('<svg/>'))).toBe(true);
    expect(svgMatch(enc('  <?xml version="1.0"?><!-- c --><svg width="1">'))).toBe(true);
    expect(svgMatch(enc('<?xml version="1.0"?><html><svg>'))).toBe(false);
    expect(svgMatch(enc('<svgx>'))).toBe(false);
    for (const s of ['png/sample.png', 'pdf/sample.pdf', 'x509/sample.crt', 'deb/sample.deb']) expect(svgMatch(await load(s))).toBe(false);
  });

  test('truncated documents and unclosed tags stay mapped', async () => {
    const b = await load('svg/sample.svg');
    for (let n = 1; n < b.length; n += 7) expectCoverage(run(svg, b.subarray(0, n)), n);
    for (const s of ['<svg width="1', '<svg><!-- open', '<svg><g', '<<<<', '<svg><![CDATA[x', '<!DOCTYPE svg [ <!ENTITY']) expectCoverage(run(svg, enc(s)), enc(s).length);
  });

  test('a huge flat document is capped', () => {
    const b = enc('<svg>' + '<r/>'.repeat(30000) + '</svg>');
    const m = run(svg, b);
    expectCoverage(m, b.length);
    expect(m.fields.at(-1)!.name).toBe('Rest of the document');
  });

  test('mutations never throw and keep coverage', async () => {
    const b = await load('svg/sample.svg');
    for (const c of mutations(b, 300)) expectCoverage(run(svg, c), c.length);
  });
});
