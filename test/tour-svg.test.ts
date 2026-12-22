import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { svg } from '../src/formats/svg';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/svg/' + path));
const enc = (s: string) => new TextEncoder().encode(s);
/** Runs the SVG parser directly: a cut file may no longer match SVG, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  svg(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const NS = 'xmlns="http://www.w3.org/2000/svg"';

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('SVG read-order tour', () => {
  test('sample: declaration, comment, root, namespace, size and viewBox, then each element to </svg>', () => {
    const b = load('sample.svg');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 38], [0x27, 37], [0x4d, 83], [0x52, 34], [0x75, 22], [0x8c, 19], [0xa3, 7], [0xc8, 6], [0x185, 64], [0x1c8, 63], [0x20a, 56], [0x24c, 6], [0x252, 1]]);
    const s = say(b);
    expect(s[0]).toBe('Read the XML declaration: version 1.0, encoding UTF-8.');
    expect(s[3]).toContain('the SVG namespace');
    expect(s[4]).toContain('width 64, height 48, so the drawing is 64 × 48 CSS pixels');
    expect(s[5]).toContain('one user unit is 64 / 64 = 1 CSS pixel.');
    expect(s[6]).toContain('“File Anatomy sample”');
    expect(s[7]).toContain('(3 elements inside, defines #g)');
    expect(s[8]).toContain('x 4, y 4, width 56, height 40. It is the first graphic element');
    expect(s[10]).toContain('text “FA”');
    expect(s[11]).toContain('</svg> at 0x24C closes the root');
    expect(s[12]).toContain('ends with 1 byte of whitespace');
    expect(tour(b, 'tr')[5]!.say).toContain('64 / 64 = 1 CSS pikseli');
    same(b);
  });

  test('presets: DOCTYPE and style, no declaration, BOM with use jumping to its symbol', () => {
    const d = load('presets/doctype.svg');
    expect(at(d)).toEqual([[0, 37], [0x26, 98], [0x89, 77], [0x8e, 34], [0xbf, 22], [0xd9, 7], [0x112, 32], [0x133, 6], [0x139, 1]]);
    expect(say(d)[0]).toContain('no encoding, so the text is UTF-8, standalone no');
    expect(say(d)[1]).toContain('public id “-//W3C//DTD SVG 1.1//EN”');
    expect(say(d)[1]).toContain('need not read the external DTD');
    expect(say(d)[4]).toContain('With no viewBox, one user unit is one CSS pixel');
    expect(say(d)[5]).toContain('(39 bytes)');
    const m = load('presets/minimal.svg');
    expect(at(m)).toEqual([[0, 58], [5, 34], [0x28, 17], [0x3a, 43], [0x65, 6], [0x6b, 1]]);
    expect(say(m)[0]).toStartWith('No XML declaration, so the text is XML 1.0 in UTF-8.');
    expect(say(m)[2]).toContain('gives only the aspect ratio, 8 : 8');
    const y = load('presets/symbols.svg');
    expect(at(y)).toEqual([[0, 3], [3, 103], [8, 34], [0x56, 19], [0x6d, 6], [0xd0, 68], [0x78, 37], [0x117, 63], [0x78, 37], [0x159, 47], [0x189, 6], [0x18f, 1]]);
    expect(say(y)[4]).toContain('(2 elements inside, defines #dot)');
    expect(say(y)[5]).toContain('It points at #dot, defined at 0x78');
    expect(say(y)[6]).toContain('Jump to #dot at 0x78, a <symbol>');
    expect(say(y)[9]).toContain('d holds 4 command letters and starts with M 32 2: move to (32, 2)');
    for (const b of [d, m, y]) same(b);
  });

  test('the cut sample: each truncation says where the text stops', () => {
    const b = load('sample.svg');
    expect(tour(b.subarray(0, 10)).map((s) => s.say)).toEqual([
      'Read the XML declaration at 0x0: it is cut, as the text ends at 0xA before its closing ?>.',
      'The text ends at 0xA without an <svg> root element, so there is nothing to draw.',
    ]);
    expect(at(b.subarray(0, 80))).toEqual([[0, 38], [0x27, 37], [0x4d, 3]]);
    const c = b.subarray(0, 150);
    expect(at(c).slice(2)).toEqual([[0x4d, 73], [0x52, 34], [0x75, 22], [0x4d, 73]]);
    expect(last(c)).toContain('ends at 0x96 without the </svg> end tag that closes the root; 1 element is still open, the innermost <svg>');
    const g = b.subarray(0, 300);
    expect(at(g).at(-1)).toEqual([0x10d, 31]);
    expect(last(g)).toContain('4 elements are still open, the innermost <stop>');
    expect(last(b.subarray(0, 0x24e))).toContain('without the </svg> end tag');
    for (const n of [1, 10, 38, 80, 150, 300, 0x24e, 0x252]) same(b.subarray(0, n));
    expect(tour(new Uint8Array(0))).toEqual([]);
  });

  test('viewBox scales, units and errors', () => {
    const v = (w: string, h: string, vb: string, more = '') => say(enc(`<svg ${NS} width="${w}" height="${h}" viewBox="${vb}"${more}/>`))[3]!;
    expect(v('100', '50', '0 0 10 10')).toContain('100 / 10 = 10 across and 50 / 10 = 5 down; with the default preserveAspectRatio, xMidYMid meet, the smaller, 5, applies');
    expect(v('100', '50', '0 0 10 10', ' preserveAspectRatio="none"')).toContain('preserveAspectRatio “none” decides the fit');
    expect(v('10cm', '50', '0 0 10 20')).toContain('not plain pixel numbers');
    expect(v('8', '8', '0 0 10 -10')).toContain('negative width or height');
    expect(v('8', '8', '0 0 0 10')).toContain('width or height of 0');
    expect(v('8', '8', '0 0 ten')).toContain('is not four valid numbers');
    const one = (size: string) => say(enc(`<svg ${NS}${size} viewBox="0 0 4 2"/>`)).find((x) => x.startsWith('viewBox'));
    expect(one('')).toContain('With no width or height, the viewBox gives only the aspect ratio, 4 : 2');
    expect(one(' width="8"')).toContain('With only a width, the other side follows from the viewBox aspect ratio, 4 : 2.');
    expect(one(' height="8"')).toContain('With only a height, the other side');
    const s = enc(`<svg ${NS} width="100" height="50" viewBox="0 0 10 10" /> `);
    expect(say(s)[0]).toContain('It closes itself with />');
    expect(at(s).at(-1)).toEqual([s.length - 1, 1]);
  });

  test('use targets, path data errors, namespace, trailing content', () => {
    const b = enc(`<svg ${NS} width="1" height="1"><g fill="red"><use href="#nope"/><use href="o.svg#a"/><use/><path d="L 1 2"/><path d="m1"/><path/><path d="m 3,4 l5 5"/></g></svg> <!-- x --> junk`);
    const s = say(b);
    expect(s[3]).toContain('drawn in order; its attributes: fill.');
    expect(s[4]).toContain('no element in the file has that id, so it draws nothing');
    expect(s[5]).toContain('“o.svg#a”, outside this file');
    expect(s[6]).toContain('It has no href');
    expect(s[7]).toContain('starts with “L 1 2”, not a moveto');
    expect(s[8]).toContain('starts with m but lacks the x and y');
    expect(s[9]).toContain('It has no path data');
    expect(s[10]).toContain('2 command letters and starts with m 3 4: move to (3, 4), since a relative move at the start counts as absolute');
    expect(last(b)).toContain('is other content, which XML does not allow');
    same(b);
    const c = enc(`<?xml-stylesheet href="a.css"?><!--a--><svg:svg xmlns:svg="x"><svg:rect/></svg:svg><!--z-->`);
    expect(say(c)[0]).toContain('Pass the 2 comments and processing instructions between 0x0 and 0x27');
    expect(say(c)[2]).toContain('xmlns:svg is “x”, not http://www.w3.org/2000/svg');
    expect(say(c)[4]).toContain('</svg:svg> at 0x49');
    expect(last(c)).toContain('only whitespace, comments and processing instructions');
    same(c);
  });

  test('regressions: numbers out of range, exponents, non-ASCII ids, namespaces', () => {
    const v = (w: string, h: string, vb: string) => say(enc(`<svg ${NS} width="${w}" height="${h}" viewBox="${vb}"/>`));
    // a value longer than the 60 characters shown was judged on the shortened text
    expect(v('10', '10', `0.${'0'.repeat(40)} 0 10.${'0'.repeat(40)} 10`)[3]).toContain('one user unit is 10 / 10 = 1 CSS pixel.');
    expect(v('10', '10', '0 0 1e400 10')[3]).toContain('is not four valid numbers');
    expect(v('1e400', '10', '0 0 1 1')[2]).toBe('Read the size: width 1e400, height 10.');
    expect(v('1', '1', '0 0 1e9 1e9')[3]).toContain('1 / 1,000,000,000 = 0.000000001 CSS pixels.');
    // e in an exponent is not a command letter
    expect(say(enc(`<svg ${NS}><path d="M1e2 3 L 4 5"/></svg>`))[2]).toContain('2 command letters and starts with M 1e2 3: move to (1e2, 3)');
    expect(say(enc(`<svg ${NS}><path d=",M 1 2"/></svg>`))[2]).toContain('starts with “,M 1 2”, not a moveto');
    const u = enc(`<svg ${NS}><defs><circle id="ç" r="1"/></defs><use href="#ç"/></svg>`);
    expect(say(u)[2]).toContain('defines #ç)');
    expect(say(u)[3]).toContain('It points at #ç, defined at 0x2E.');
    expect(say(u)[4]).toContain('Jump to #ç at 0x2E');
    expect(tour(u, 'tr')[2]!.say).toContain('tanımladığı kimlik: #ç');
    const ids = enc(`<svg ${NS}><defs><i id="a"/><i id="b"/><i id="c"/><i id="d"/><i id="e"/></defs></svg>`);
    expect(say(ids)[2]).toContain('defines #a, #b, #c, #d, …)');
    expect(tour(ids, 'tr')[2]!.say).toContain('tanımladığı kimlikler: #a');
    const n = enc(`<svg><rect/></svg>`);
    expect(say(n)[1]).toContain('The root has no xmlns attribute');
    expect(say(n)[2]).toBe('Pass <rect> at 0x5: it is not in the SVG namespace, so it is not drawn as SVG.');
    expect(say(enc(`<svg ${NS}><svg:rect/><x:y xmlns:x="http://www.w3.org/2000/svg"/></svg>`)).slice(2, 4)).toEqual([
      'Pass <svg:rect> at 0x28: it is not in the SVG namespace, so it is not drawn as SVG.',
      'Pass <x:y> at 0x33: this tour does not describe it.',
    ]);
    const bom = enc(`\ufeff<?xml version="1.0" encoding="ISO-8859-1"?><svg ${NS}/>`);
    expect(say(bom)[1]).toContain('but the byte order mark before it already marks the text as UTF-8: the two disagree');
    for (const b of [u, ids, n, bom]) same(b);
  });

  test('regressions: end tags that do not close the root, and what may follow it', () => {
    const m = enc(`<svg ${NS}><g><rect/></svg><circle/>`);
    expect(at(m).slice(2)).toEqual([[0x28, 3], [0x2b, 7], [0x32, 6]]);
    expect(last(m)).toBe('The end tag at 0x32 does not match the open <g> from 0x28: a mismatched end tag is a fatal XML error, so the document is not well-formed and reading stops here.');
    expect(last(enc(`<svg ${NS}><g></svg></g></svg>`))).toContain('The end tag at 0x2B does not match the open <g>');
    expect(last(enc(`<svg ${NS}/></svg>`))).toContain('is other content, which XML does not allow');
    const cut = enc(`<svg ${NS}></svg`);
    expect(last(cut)).toContain('without the </svg> end tag');
    const d = enc(`<svg ${NS}></svg><?xml version="1.0"?>`);
    expect(at(d)[0]).toEqual([0, 40]);
    expect(last(d)).toContain('is other content');
    const t = enc(`<svg ${NS}><rect/></svg><!DOCTYPE svg>`);
    expect(say(t)[0]).toStartWith('No XML declaration');
    expect(last(t)).toContain('is other content');
    expect(last(enc(`<svg ${NS}></svg>\x0c`))).toContain('is other content');
    expect(last(enc(`<svg ${NS}></svg> <?xml-stylesheet href="a"?>`))).toContain('only whitespace, comments and processing instructions');
    for (const b of [m, cut, d, t]) same(b);
  });

  test('a long run of comments after the root costs one pass', () => {
    const b = enc(`<svg ${NS}></svg>` + '<!--'.repeat(40000));
    const t0 = performance.now();
    expect(last(b)).toContain('is other content');
    expect(performance.now() - t0).toBeLessThan(500);
  });

  test('multi-byte text keeps byte offsets; scripts are only named', () => {
    const b = enc(`<svg ${NS}><text>é<tspan>ü</tspan></text><title>çé</title><script>alert(1)</script><polygon points="1,2 3,4 5,6"/></svg>`);
    expect(at(b).slice(2, 6)).toEqual([[0x28, 6], [0x48, 7], [0x5b, 8], [0x74, 31]]);
    expect(say(b)[2]).toContain('text “é”');
    expect(say(b)[3]).toContain('“çé”');
    expect(say(b)[4]).toContain('A <script> sits at 0x5B');
    expect(say(b)[5]).toContain('3 points');
    same(b);
  });

  test('long runs are summed up and the token limit is said', () => {
    const b = enc(`<svg ${NS}>` + '<rect/>'.repeat(100) + '</svg>');
    const s = tour(b);
    expect(s.length).toBe(28);
    expect(s[26]!.say).toContain('76 more elements follow up to 0x2E4');
    expect(s.at(-1)!.say).toContain('</svg> at 0x2E4');
    same(b);
    const deep = enc('<svg>' + '<g>'.repeat(30000));
    expect(last(deep)).toContain('Only the first 20,000 tokens are walked; the remaining 30,003 bytes from 0xEA62 are not.');
    same(deep);
  });

  test('a namespace given by an entity of the DOCTYPE is resolved, an unknown entity is not', () => {
    const src = (name: string) => enc(`<!DOCTYPE svg [<!ENTITY ns_svg "http://www.w3.org/2000/svg">]><svg xmlns="&${name};"><path d="M0 0h9"/></svg>`);
    const known = say(src('ns_svg')).join('\n');
    expect(known).toContain('xmlns is &ns_svg;, which the DOCTYPE declares as http://www.w3.org/2000/svg, the SVG namespace');
    expect(known).toContain('Draw <path>');
    expect(known).not.toContain('not in the SVG namespace');
    expect(say(src('other')).join('\n')).toContain('not in the SVG namespace');
    same(src('ns_svg'));
  });
});
