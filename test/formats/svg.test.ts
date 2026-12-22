import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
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

  const NS = 'xmlns="http://www.w3.org/2000/svg"';
  const status = (s: string) => diagnose(run(svg, enc(s)), enc(s), translator('en')).status;

  test('matcher: many comments without a root cost no time, and a subset may hold a bracket', () => {
    const many = '<!-- a -->\n'.repeat(40);
    const start = performance.now();
    expect(svgMatch(enc(many + '<html/>'))).toBe(false);
    expect(performance.now() - start).toBeLessThan(50);
    expect(svgMatch(enc(many + '<svg>'))).toBe(true);
    expect(svgMatch(enc('<!DOCTYPE svg [<!ENTITY a "x]y">]><svg>'))).toBe(true);
  });

  test('a DOCTYPE subset closed by ]> leaves the root element to the root', () => {
    for (const v of ['b', 'x]y>z']) {
      const s = `<!DOCTYPE svg [<!ENTITY a "${v}">]><svg ${NS}><path d="M0 0h9"/></svg>`;
      const m = run(svg, enc(s));
      expectCoverage(m, enc(s).length);
      expect(field(m, 'Document type')?.n).toBe(s.indexOf('<svg'));
      expect(field(m, 'Root element')?.val).toBe('<svg');
      expect(status(s)).toBe('healthy');
    }
  });

  test('an end tag cut by the end of the text is a cut file, a mismatched one is a wrong value', () => {
    const cut = `<svg ${NS}><path d="M0 0h9"/></sv`;
    expect(run(svg, enc(cut)).short).toBe(cut.length);
    expect(field(run(svg, enc(cut)), 'End tag')?.val).toBe('</sv');
    expect(status(cut)).toBe('broken');
    const mixed = `<svg ${NS}><g></path></svg>`;
    expect(run(svg, enc(mixed)).fields.filter((f) => f.bad).map((f) => f.val)).toEqual(['</path>']);
    expect(status(mixed)).toBe('suspicious');
    expect(status(`<svg ${NS}><g></g></svg>`)).toBe('healthy');
  });

  test('a long tag cut inside its data costs one pass', () => {
    const s = `<svg ${NS}><path d="M0 0${'1234,5678-'.repeat(50000)}`;
    const start = performance.now();
    const m = run(svg, enc(s));
    expect(performance.now() - start).toBeLessThan(500);
    expectCoverage(m, s.length);
    expect(status(s)).toBe('broken');
  });

  test('content after the root is flagged once, a comment cut there is a cut file', () => {
    const root = `<svg ${NS}></svg>`;
    for (const x of ['</g></g>', '<g/>text<g/>', '<![CDATA[x]]>']) {
      expect(run(svg, enc(root + '\n' + x)).fields.filter((f) => f.bad).map((f) => f.o)).toEqual([root.length + 1]);
      expect(status(root + '\n' + x)).toBe('suspicious');
    }
    expect(status(`${root}\n<!-- a --><?b c?>\n`)).toBe('healthy');
    expect(status(`${root}<!-- a`)).toBe('broken');
  });

  test('past the token cap the document is not called fully checked', () => {
    const m = run(svg, enc(`<svg ${NS}>${'<g></g>'.repeat(15000)}</svg>`));
    expect(m.full).toBe(true);
    expect(m.err).toContain('20,000');
  });
});
