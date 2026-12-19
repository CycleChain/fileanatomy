import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { nitf } from '../src/formats/nitf';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/nitf/' + path));
/** Runs the NITF parser directly, so cut and damaged files are toured too. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  nitf(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const ascii = (s: string) => new TextEncoder().encode(s);
const put = (b: Uint8Array, o: number, s: string) => b.set(ascii(s), o);
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of xs) (out.set(x, o), (o += x.length));
  return out;
};
const PRESETS = ['sample.ntf', 'presets/rgb.ntf', 'presets/text.ntf', 'presets/nsif.nsf'];
/** Profile, CLEVEL/STYPE, FSCLAS, ENCRYP, FL, HL: the same in every file. */
const HEADER = [[0, 9], [9, 6], [0x77, 1], [0x128, 1], [0x156, 12], [0x162, 6]];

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

describe('NITF read-order tour', () => {
  test('sample: header fields, the segment table, then the image subheader and its data', () => {
    const b = load('sample.ntf');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x168, 19], [0x17b, 15], [0x18a, 10], [0x194, 2], [0x2e1, 16], [0x2f1, 21], [0x307, 1], [0x308, 3], [0x30b, 14], [0x31a, 19], [0x34b, 1], [0x34b, 64]]);
    const s = say(b);
    expect(s[0]).toContain('NITF02.10, so this is NITF 2.1');
    expect(s[1]).toContain('CLEVEL 03: this level allows images up to 2048 × 2048 pixels and files smaller than 50 MB. STYPE is BF01');
    expect(s[2]).toContain('FSCLAS at 0x77 is U (unclassified)');
    expect(s[3]).toContain('ENCRYP at 0x128: 0, the file is not encrypted');
    expect(s[4]).toContain('It is 907, the size of this file: nothing is missing');
    expect(s[5]).toContain('HL is 404: the file header is 404 bytes long, so the first segment should start at 0x194');
    expect(s[6]).toBe('NUMI is 1: one image segment. LISH1 gives its subheader length, 439 bytes, and LI1 its data length, 64 bytes.');
    expect(s[7]).toBe('NUMS, NUMX, NUMT, NUMDES and NUMRES are 0: no graphic, reserved, text, DES or reserved extension segments.');
    expect(s[8]).toBe('UDHDL and XHDL are 0: the header carries no TREs. The header ends at 0x194, as HL says.');
    expect(s[9]).toBe('The first segment, image segment 1, starts at 0x194, with IM.');
    expect(s[10]).toContain('NROWS at 0x2E1: 8 rows of 8 pixels');
    expect(s[11]).toContain('PVTYPE INT, IREP MONO, ICAT VIS');
    expect(s[11]).toContain('ABPP 8: 8 bits of each value are significant');
    expect(s[12]).toContain('ICORDS at 0x307 is blank');
    expect(s[13]).toBe('NICOM 0: no comments. IC NC (not compressed): the blocks are stored as plain pixel values.');
    expect(s[14]).toBe('NBANDS 1: band 1 is M.');
    expect(s[15]).toBe('IMODE B (band interleaved by block): 1 × 1 blocks of 8 × 8 pixels; NBPP 8 bits per value.');
    expect(s[16]).toContain('0x194 + 439 = 0x34B, right after the subheader. Its first byte is the top-left pixel: 00.');
    expect(s[17]).toBe('Uncompressed, 1 × 1 blocks of 8 × 8 pixels × 1 band × 1 byte make 64 bytes, which is LI. The data ends at 0x34B + 64 = 0x38B. That is the end of the file.');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[1]).toContain('50 MB’tan küçük dosyalara izin verir');
    expect(tr[8]).toContain('Başlık, HL’nin dediği gibi 0x194 konumunda biter.');
    expect(tr[17]).toContain('1 × 1 blok × 8 × 8 piksel × 1 bant × 1 byte = 64 byte; LI de bunu verir');
    same(b);
  });

  test('RGB preset: three bands and the first pixel’s three bytes', () => {
    const b = load('presets/rgb.ntf');
    expect(at(b).slice(-4)).toEqual([[0x30b, 40], [0x334, 19], [0x365, 3], [0x365, 48]]);
    const s = say(b);
    expect(s.at(-4)).toBe('NBANDS 3: the bands are R, G and B.');
    expect(s.at(-3)).toContain('IMODE P (pixel interleaved): 1 × 1 blocks of 4 × 4 pixels');
    expect(s.at(-2)).toContain('Its first 3 bytes are the top-left pixel’s bands R, G and B: 00 00 80.');
    expect(s.at(-1)).toContain('1 × 1 blocks of 4 × 4 pixels × 3 bands × 1 byte make 48 bytes, which is LI');
    same(b);
  });

  test('text preset: the count runs split around NUMT, then the TE segment after the image data', () => {
    const b = load('presets/text.ntf');
    expect(at(b).slice(6, 9)).toEqual([[0x168, 19], [0x17b, 6], [0x181, 12]]);
    expect(at(b).slice(-4)).toEqual([[0x354, 64], [0x394, 2], [0x4a6, 3], [0x4ae, 42]]);
    const s = say(b);
    expect(s[7]).toBe('NUMS and NUMX are 0: no graphic or reserved segments.');
    expect(s[8]).toContain('NUMT is 1: one text segment. LTSH1 gives its subheader length, 282 bytes, and LT1 its data length, 42 bytes.');
    expect(s[9]).toBe('NUMDES and NUMRES are 0: no DES or reserved extension segments.');
    expect(s.at(-4)).not.toContain('end of the file');
    expect(s.at(-3)).toBe('The previous segment’s data ends at 0x354 + 64 = 0x394; the first text segment starts there, with TE.');
    expect(s.at(-2)).toContain('TXTFMT at 0x4A6: STA (standard ASCII)');
    expect(s.at(-1)).toBe('The text starts at 0x394 + 282 = 0x4AE and LT gives 42 bytes: “Synthetic text segment for File Anatomy.”. It ends at 0x4D8. That is the end of the file.');
    same(b);
  });

  test('NSIF preset: geolocation, a comment, and a DES segment', () => {
    const b = load('presets/nsif.nsf');
    expect(at(b)[0]).toEqual([0, 9]);
    expect(say(b)[0]).toContain('NSIF01.00, so this is NSIF 1.0');
    expect(at(b).slice(-11)).toEqual([[0x1a1, 2], [0x2ee, 16], [0x2fe, 21], [0x314, 61], [0x351, 83], [0x3a4, 14], [0x3b3, 19], [0x3e4, 1], [0x3e4, 64], [0x424, 2], [0x4ec, 22]]);
    const s = say(b);
    expect(s).toContain('NUMDES is 1: one DES segment. LDSH1 gives its subheader length, 200 bytes, and LD1 its data length, 22 bytes.');
    expect(s).toContain('ICORDS at 0x314 is G (geographic): the 60-byte IGEOLO after it gives the four corners, the first “000000N0000000E”.');
    expect(s).toContain('NICOM 1: skip 1 comment of 80 bytes. IC NC (not compressed): the blocks are stored as plain pixel values.');
    expect(s.at(-1)).toBe('DESID is “TEST_DES”. Its data starts at 0x424 + 200 = 0x4EC and takes 22 bytes, up to 0x502. That is the end of the file.');
    same(b);
  });

  test('more segments of one kind: the first is read in full, the rest in one step', () => {
    const b = load('sample.ntf');
    const head = b.slice(0, 0x17b);
    put(head, 0x156, '000000001945');
    put(head, 0x162, '000436');
    put(head, 0x168, '003');
    const three = cat(head, ascii('0004390000000064'.repeat(2)), b.slice(0x17b, 404), b.slice(404), b.slice(404), b.slice(404));
    expect(three.length).toBe(1945);
    expect(at(three)[6]).toEqual([0x168, 51]);
    expect(say(three)[6]).toContain('NUMI is 3: 3 image segments, each with a 6-digit LISH and a 10-digit LI. Their subheaders take 1,317 bytes and their data 192 bytes.');
    expect(at(three).at(-1)).toEqual([0x5a2, 503]);
    expect(last(three)).toBe('Read image segments 2 to 3 the same way: each starts where the previous one’s data ends. The last runs from 0x5A2 to 0x799. That is the end of the file.');
    expect(say(three).at(-2)).not.toContain('end of the file');
    same(three);
    // cut inside segment 2: the run step says where the file stops
    const cut = three.slice(0, 1200);
    expect(last(cut)).toBe('The file ends at 0x4B0, 242 bytes short of the end of image segment 2 at 0x3AB.');
    same(cut);
  });

  test('a compressed image: COMRAT is read and the stream is not decoded', () => {
    const b = load('sample.ntf');
    put(b, 0x16b, '000443');
    put(b, 0x156, '000000000911');
    put(b, 0x309, 'C3');
    const c3 = cat(b.slice(0, 0x30b), ascii('00.5'), b.slice(0x30b));
    expect(at(c3).slice(-4)).toEqual([[0x308, 7], [0x30f, 14], [0x31e, 19], [0x34f, 64]]);
    expect(say(c3)).toContain('NICOM 0: no comments. IC C3 (JPEG), COMRAT 00.5: the data is a compressed stream, which this walk does not decode.');
    expect(last(c3)).toBe('The image data starts at 0x194 + 443 = 0x34F, right after the subheader. LI gives 64 bytes of C3 data, which this walk does not decode. The data ends at 0x34F + 64 = 0x38F. That is the end of the file.');
    same(c3);
  });

  test('FL and HL that disagree with the file are said', () => {
    const b = load('sample.ntf');
    const more = cat(b, new Uint8Array(5));
    expect(say(more)[4]).toContain('It is 907; the file has 5 bytes more, past that end.');
    expect(last(more)).toContain('The data ends at 0x34B + 64 = 0x38B. 5 bytes follow it.');
    const streamed = b.slice();
    put(streamed, 0x156, '999999999999');
    expect(say(streamed)[4]).toContain('It is 999999999999: the length was not known when the file was written');
    const junk = b.slice();
    put(junk, 0x156, '00000000090x');
    expect(say(junk)[4]).toContain('It is “00000000090x”, not a usable length');
    const far = b.slice();
    put(far, 0x162, '000500');
    expect(say(far)[8]).toContain('The fields end at 0x194, but HL says 0x1F4; this walk starts the segments at HL.');
    expect(say(far)[9]).toContain('starts at 0x1F4, but its first 2 bytes are “  ”, not IM.');
    const near = b.slice();
    put(near, 0x162, '000300');
    expect(say(near)[8]).toContain('HL says 0x12C, but the fields take 404 bytes; this walk starts the segments at 0x194.');
    for (const x of [more, streamed, junk, far, near]) same(x);
  });

  test('a cut file says where it stops', () => {
    const b = load('presets/text.ntf');
    expect(last(b.slice(0, 10))).toBe('The file ends at 0xA, 5 bytes short of the end of CLEVEL and STYPE at 0x9.');
    expect(last(b.slice(0, 100))).toBe('The file ends at 0x64, before FSCLAS at 0x77.');
    expect(last(b.slice(0, 0x172))).toBe('The file ends at 0x172, 9 bytes short of the end of NUMI and its lengths at 0x168.');
    expect(last(b.slice(0, 0x200))).toBe('The file ends at 0x200, before NROWS at 0x2EA.');
    expect(last(b.slice(0, 0x356))).toBe('The file ends at 0x356, 62 bytes short of the end of the image data at 0x354.');
    expect(at(b.slice(0, 0x356)).at(-1)).toEqual([0x354, 2]);
    expect(say(b.slice(0, 0x356)).at(-2)).toContain('Its first byte is the top-left pixel: 00.');
    expect(last(b.slice(0, 0x4b0))).toBe('The file ends at 0x4B0, 40 bytes short of the end of the text at 0x4AE.');
    expect(tour(b.slice(0, 0x4b0), 'tr').at(-1)!.say).toBe('Dosya 0x4B0 konumunda biter; 0x4AE konumundaki metin için 40 byte eksik.');
    const fl = load('sample.ntf');
    expect(say(fl.slice(0, 0x300))[4]).toContain('It is 907, but the file has only 768 bytes, 139 fewer.');
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x1a0 ? 3 : 1) same(whole.slice(0, n));
    }
  });

  test('hostile counts and lengths do not throw or run long', () => {
    const b = load('sample.ntf');
    put(b, 0x168, '999');
    put(b, 0x16b, '9999999999999999');
    let start = performance.now();
    same(b);
    expect(last(b)).toContain('The file ends at 0x38B');
    const x = load('sample.ntf');
    put(x, 0x16b, 'abcdef');
    put(x, 0x17e, 'zz9');
    same(x);
    expect(say(x)).toContain('NUMX at 0x17E is “zz9”, not a number; it counts as 0.');
    put(x, 0x17e, '004');
    expect(say(x)).toContain('NUMX is 4, but this count is reserved and must be 000; no length fields follow it.');
    same(x);
    const n = load('presets/rgb.ntf');
    put(n, 0x30b, '0');
    put(n, 0x30c, '99999');
    same(n);
    expect(performance.now() - start).toBeLessThan(1000);
    // 999 empty image segments: the summary keeps the tour short
    const many = cat(load('sample.ntf').slice(0, 0x16b), ascii('0000000000000000'.repeat(999)), load('sample.ntf').slice(0x17b, 404));
    put(many, 0x168, '999');
    start = performance.now();
    same(many);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  test('regressions: NBPP inside the IMODE step, cut counts, empty segments, singulars and broken values', () => {
    const b = load('sample.ntf');
    // the IMODE step names NBPP, so it covers NBPP's 2 bytes too
    expect(at(b)[15]).toEqual([0x31a, 19]);
    // a cut before NUMDES names NUMDES, not UDHDL
    expect(last(b.slice(0, 0x184))).toBe('The file ends at 0x184, before NUMDES at 0x184.');
    same(b.slice(0, 0x184));
    expect(last(cat(b, new Uint8Array(1)))).toContain('0x38B. 1 byte follows it.');
    // LI 0: the segment ends with its subheader
    const li0 = b.slice(0, 0x34b);
    put(li0, 0x156, '000000000843');
    put(li0, 0x171, '0000000000');
    expect(at(li0).at(-1)).toEqual([0x34a, 1]);
    expect(last(li0)).toBe('LI is 0: the segment ends with its subheader at 0x194 + 439 = 0x34B, with no image data. That is the end of the file.');
    expect(tour(li0, 'tr').at(-1)!.say).toBe('LI 0: bölüm 0x194 + 439 = 0x34B konumunda, alt başlığıyla biter; görüntü verisi yok. Burası dosyanın sonu.');
    same(li0);
    // an empty second image at the end of the file is still reached
    const two = cat(b.slice(0, 0x17b), ascii('0000000000000000'), b.slice(0x17b));
    put(two, 0x156, '000000000923');
    put(two, 0x162, '000420');
    put(two, 0x168, '002');
    expect(last(two)).toBe('The file ends at 0x39B, before image segment 2 at 0x39B.');
    same(two);
    const odd = b.slice();
    put(odd, 0x2e1, '0000000x');
    put(odd, 0x2f1, '   ');
    put(odd, 0x304, 'x8');
    put(odd, 0x32b, '01');
    put(odd, 0x181, 'zz1');
    const s = say(odd);
    expect(s).toContain('Skip the identifiers, the 167-byte image security block and ISORCE to NROWS at 0x2E1: NROWS “0000000x” and NCOLS “00000008” are not both numbers.');
    expect(s).toContain('PVTYPE blank, IREP MONO, ICAT VIS: the pixel value type, how the bands form a picture, and the kind of sensor. ABPP “x8” is not a number.');
    expect(s).toContain('IMODE B (band interleaved by block): 1 × 1 blocks of 8 × 8 pixels; NBPP 1 bit per value.');
    expect(tour(odd, 'tr').map((x) => x.say)).toContain('NUMS ve NUMX 0: grafik ya da ayrılmış bölüm yok.');
    same(odd);
    // more than six bands through XBANDS, one of them with a lookup table
    const rgb = load('presets/rgb.ntf');
    const band = 'M       N   0';
    const xb = cat(rgb.slice(0, 0x30b), ascii('000007' + band.repeat(6) + 'M       N   100002'), new Uint8Array(2), rgb.slice(0x333));
    put(xb, 0x156, String(xb.length).padStart(12, '0'));
    put(xb, 0x16b, String(465 + xb.length - rgb.length).padStart(6, '0'));
    expect(say(xb)).toContain('NBANDS 0, so XBANDS gives the count, 7: the bands are M, M, M, M, M, M, …; 1 band carries lookup tables.');
    expect(tour(xb, 'tr').map((x) => x.say)).toContain('NBANDS 0; sayıyı XBANDS veriyor (7): bantlar M, M, M, M, M, M, …; 1 bant arama tablosu taşır.');
    same(xb);
  });
});
