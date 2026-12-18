import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/avi/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);

const u16 = (...x: number[]) => x.flatMap((v) => [v & 255, (v >> 8) & 255]);
const u32 = (...x: number[]) => x.flatMap((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
/** A chunk with its pad byte. */
const chunk = (id: string, data: number[]) => [...chars(id), ...u32(data.length), ...data, ...(data.length & 1 ? [0] : [])];
const list = (type: string, ...kids: number[][]) => chunk('LIST', [...chars(type), ...kids.flat()]);
const riff = (form: string, ...kids: number[][]) => chunk('RIFF', [...chars(form), ...kids.flat()]);
const avih = (flags: number, streams: number) => chunk('avih', u32(40000, 0, 0, flags, 3, 0, streams, 0, 4, 4, 0, 0, 0, 0));
const vids = list('strl', chunk('strh', [...chars('vidsDIB '), ...u32(0, 0, 0, 1, 25, 0, 3, 0, 0, 0), ...u16(0, 0, 4, 4)]), chunk('strf', u32(40, 4, 4).concat(u16(1, 8), u32(0, 16, 0, 0, 0, 0))));

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(1);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('AVI read-order tour', () => {
  test('MJPEG + PCM: hdrl, both stream lists, past JUNK to movi, idx1 first, then the chunks', () => {
    const b = load('sample.avi');
    expect(at(b)).toEqual([
      [0, 12], [4, 4], [0xc, 12], [0x20, 4], [0x2c, 4], [0x30, 12], [0x40, 8],
      [0x58, 12], [0x6c, 8], [0x80, 16], [0xb0, 16],
      [0x1140, 12], [0x1154, 8], [0x1168, 16], [0x1194, 16],
      [0x21c4, 8], [0x22d0, 8], [0x26d0, 12],
      [0x4926, 8], [0x492e, 16], [0x49be, 16],
      [0x26dc, 8], [0x2842, 8], [0x45de, 8],
    ]);
    const s = say(b);
    expect(s[1]).toContain('18,886 + 8 = 18,894');
    expect(s[3]).toContain('1,000,000 / 500,000 = 2 frames per second');
    expect(s[4]).toContain('Flags 0x910: HASINDEX is set');
    expect(s[5]).toContain('streams 2: expect 2 strl lists');
    expect(s[9]).toContain('Length 2 frames: 2 × 1 / 2 = 1 s');
    expect(s[10]).toContain('compression MJPG');
    expect(s[13]).toContain('8,000 / 1 = 8,000 units per second');
    expect(s[14]).toContain('16-byte WAVEFORMAT: format tag 0x1 (PCM), 1 channel, 8,000 Hz, 8 bits');
    expect(s[17]).toContain('read idx1 at 0x4926 first');
    expect(s[18]).toContain('160 / 16 = 10 entries');
    expect(s[19]).toContain('0x26D8 + 0x4 = 0x26DC holds 00dc, so every offset here is relative to movi');
    expect(s[20]).toContain('01wb at 0x45DE, size 832, the last chunk in movi. 10 of 10 entries');
    expect(s[21]).toContain('0x26E4 + 349 + 1 pad byte = 0x2842. It starts with FF D8');
    expect(last(b)).toContain('0x45E6 + 832 = 0x4926, the end of movi. movi holds 10 chunks: 2 × 00dc, 8 × 01wb. Stream 0 has 2 frames, as its strh length says.');
    expect(tour(b, 'tr')[19]!.say).toContain('0x26D8 + 0x4 = 0x26DC konumunda 00dc var; buradaki her konum movi’ye göredir');
    same(b);
  });

  test('each preset takes its own path', () => {
    const mj = load('presets/mjpeg-video.avi');
    expect(at(mj).slice(11)).toEqual([[0x1140, 8], [0x124c, 8], [0x164c, 12], [0x1808, 8], [0x1810, 16], [0x1820, 16], [0x1658, 8], [0x1730, 8]]);
    expect(say(mj)[5]).toContain('streams 1: expect 1 strl list after');
    const raw = load('presets/raw-video.avi');
    expect(say(raw)[10]).toContain('8 × −8 pixels, 1 plane, 24 bits per pixel, compression 0 (uncompressed RGB). The negative height');
    expect(say(raw)[10]).toContain('⌊(8 × 24 + 31) / 32⌋ × 4 = 24 bytes, so a frame is 24 × 8 = 192 bytes');
    expect(say(raw)[17]).toContain('192 bytes of data; it ends at 0x1660 + 192 = 0x1720. That is the frame size the BITMAPINFOHEADER gives.');
    const pcm = load('presets/pcm-audio.avi');
    expect(say(pcm)[3]).toContain('0 microseconds per frame, so the frame rate is not here');
    expect(say(pcm)[9]).toContain('400 × 1 / 8,000 = 0.05 s');
    expect(at(pcm).slice(-3)).toEqual([[0x191c, 8], [0x1924, 16], [0x15f4, 8]]);
    expect(last(pcm)).toContain('The only chunk in movi: 00wb at 0x15F4');
    for (const b of [mj, raw, pcm]) same(b);
  });

  test('without HASINDEX movi is read in order and idx1 comes after it', () => {
    const b = load('sample.avi');
    b[0x2c] = 0;
    const s = say(b);
    expect(s[4]).toContain('HASINDEX is not set, so expect no idx1');
    expect(at(b).slice(-6)).toEqual([[0x26dc, 8], [0x2842, 8], [0x45de, 8], [0x4926, 8], [0x492e, 16], [0x49be, 16]]);
    expect(s.at(-3)).toContain('HASINDEX is not set, but the index is here');
    same(b);
  });

  test('idx1 offsets from the file start, and offsets that point at nothing', () => {
    const b = load('sample.avi');
    put32(b, 0x492e + 8, 0x26dc);
    expect(say(b)[19]).toContain('0x26DC from the start of the file holds 00dc, so every offset here counts from the file start');
    // the last entry, still relative to movi, is read by the same rule and so lands elsewhere
    expect(say(b)[20]).not.toContain('the last chunk in movi');
    put32(b, 0x492e + 8, 0x30);
    expect(say(b)[19]).toContain('neither 0x26D8 + 0x30 nor 0x30 holds 00dc, so the index does not match the data');
    expect(say(b)[20]).toContain('01wb at offset 0x1F06');
    same(b);
  });

  test('a cut file never throws, keeps both languages on the same bytes, and says what is missing', () => {
    const full = load('sample.avi');
    for (const n of [12, 0x1c, 0x40, 0x70, 0xb8, 0x1150, 0x22d8, 0x26dc, 0x26e8, 0x3000, 0x4930, 0x4940, full.length - 1]) same(full.slice(0, n));
    const cut = full.slice(0, 0x3000);
    expect(say(cut)[1]).toContain('The file is 6,606 bytes shorter than the header says');
    expect(say(cut)).toContainEqual(expect.stringContaining('HASINDEX is set, but the file has no idx1'));
    expect(last(cut)).toContain('01wb at 0x2C4A');
    expect(last(cut)).toContain('past the end of the file at 0x3000');
    expect(say(full.slice(0, 0x4940))).toContainEqual(expect.stringContaining('The file ends after 1 complete entry.'));
    expect(say(full.slice(0, 0x70))[7]).toContain('It has no complete strh');
    expect(last(full.slice(0, 0x1c))).toContain('There is no LIST movi');
  });

  test('hostile sizes stay inside the file', () => {
    for (const [o, v] of [[0x10, 0xffffffff], [0x1c, 0], [0x1c, 0xfffffff0], [0x5c, 0xffffffff], [0x26d4, 3], [0x26e0, 0xffffffff], [0x492a, 0xfffffff1], [0xb4, 0xffffffff]] as const) {
      const b = load('sample.avi');
      put32(b, o, v);
      same(b);
    }
    const b = load('sample.avi');
    put32(b, 0x1c, 10);
    expect(say(b)[3]).toContain('hdrl has no complete avih');
  });

  test('OpenDML: odml in hdrl, AVIX forms after the first, data past them', () => {
    const movi = list('movi', chunk('00db', new Array(16).fill(1)));
    const first = riff('AVI ', list('hdrl', avih(0x10, 1), vids, list('odml', chunk('dmlh', u32(9)))), movi, chunk('idx1', [...chars('00db'), ...u32(0x10, 4, 16)]));
    const avix = riff('AVIX', list('movi', chunk('00db', new Array(16).fill(2))));
    const b = new Uint8Array([...first, ...avix, ...avix, ...avix, 1, 2, 3]);
    const s = say(b);
    expect(s).toContainEqual(expect.stringContaining('its dmlh gives the total frame count over all RIFF forms, 9'));
    expect(s).toContainEqual(expect.stringContaining('That is the frame size the BITMAPINFOHEADER gives'));
    const f = first.length, x = avix.length;
    expect(at(b).slice(-4)).toEqual([[f, 12], [f + x, 12], [f + 2 * x, 12], [b.length - 3, 3]]);
    expect(s.at(-4)).toContain('RIFF AVIX at');
    expect(s.at(-2)).toContain('Read 1 more AVIX form the same way');
    expect(s.at(-1)).toContain('The last 3 bytes');
    same(b);
  });

  test('many streams and many skipped chunks are summed up', () => {
    const junk = chunk('JUNK', [0, 0]);
    const movi = list('movi', ...[0, 1, 2, 3, 4].map((k) => chunk(`0${k}db`, new Array(16).fill(k))));
    const b = new Uint8Array(riff('AVI ', list('hdrl', avih(0, 5), vids, vids, vids, vids, vids, junk, junk), junk, junk, list('INFO'), junk, movi, junk));
    const s = say(b);
    expect(s).toContainEqual(expect.stringContaining('Read 2 more stream lists the same way'));
    expect(s).toContainEqual(expect.stringContaining('Skip 2 chunks (JUNK) up to'));
    expect(s).toContainEqual(expect.stringContaining('Skip 2 chunks (LIST INFO, JUNK) up to'));
    expect(s.filter((x) => x.startsWith('The first 0'))).toHaveLength(3);
    expect(s.at(-2)).toContain('movi holds 5 chunks: 1 × 00db, 1 × 01db, 1 × 02db, 1 × 03db, 1 × 04db. Stream 0 has 1 frame, but its strh length says 3.');
    expect(s.at(-1)).toContain('Skip JUNK at');
    same(b);
  });

  test('a movi too long to count stops at its 100,000th chunk and says so', () => {
    const head = riff('AVI ', list('hdrl', avih(0, 1), vids));
    const b = new Uint8Array(head.length + 12 + 8 * 100_005);
    b.set(head);
    b.set([...chars('LIST'), ...u32(4 + 8 * 100_005), ...chars('movi')], head.length);
    for (let p = head.length + 12; p < b.length; p += 8) b.set(chars('00db'), p);
    put32(b, 4, b.length - 8);
    const s = tour(b);
    expect(s.at(-1)!.o).toBe(head.length + 12 + 8 * 99_999);
    expect(s.at(-1)!.say).toContain('Chunk 100,000 in movi: 00db');
    expect(s.at(-1)!.say).toContain('This tour stops counting here, with 100,000 × 00db; the rest of movi runs on to');
    same(b);
  });

  test('regressions: keyframes, OpenDML frame counts, long chunk runs, LIST rec, cut index and list type', () => {
    // no entry is a keyframe: say so instead of naming a keyframe to seek to
    const two = list('movi', chunk('00db', new Array(16).fill(1)), chunk('00db', new Array(16).fill(1)));
    const nokey = new Uint8Array(riff('AVI ', list('hdrl', avih(0x10, 1), vids), two, chunk('idx1', [...chars('00db'), ...u32(0, 4, 16), ...chars('00db'), ...u32(0, 28, 16)])));
    expect(say(nokey)).toContainEqual(expect.stringContaining('None of 2 entries carries the KEYFRAME flag 0x10'));
    expect(say(nokey).join()).not.toContain('a seek must start');
    expect(say(nokey)).toContainEqual(expect.stringContaining('Stream 0 uncompressed video frame'));
    same(nokey);
    // a cut idx1: its last entry in the file is not the index's last
    expect(say(load('sample.avi').slice(0, 0x492e + 16 * 3 + 4))).toContainEqual(expect.stringContaining('Entry 3, the last complete one: 01wb at 0x2C4A'));
    // strh length counts the AVIX forms too, so the first movi is not compared with it
    const avix = riff('AVIX', list('movi', chunk('00db', new Array(16).fill(2))));
    const odml = new Uint8Array([...riff('AVI ', list('hdrl', avih(0x10, 1), vids), list('movi', chunk('00db', new Array(16).fill(1)))), ...avix, ...riff('AVIX', chunk('JUNK', []))]);
    expect(say(odml).join()).not.toContain('strh length says');
    expect(say(odml).at(-2)).toContain('Its movi carries more chunks');
    expect(last(odml)).toContain('It holds no LIST movi.');
    same(odml);
    // 70 chunks in hdrl before strl and 300 before movi: both are still found
    const junk = chunk('JUNK', []);
    const many = new Uint8Array(riff('AVI ', list('hdrl', avih(0x10, 1), ...new Array(70).fill(junk), vids), ...new Array(300).fill(junk), two));
    expect(say(many)[5]).not.toContain('but hdrl holds');
    expect(say(many)).toContainEqual(expect.stringContaining('LIST strl at'));
    expect(say(many)).toContainEqual(expect.stringContaining('Skip 298 chunks (JUNK) up to'));
    expect(say(many)).toContainEqual(expect.stringContaining('LIST movi at'));
    same(many);
    // more top-level chunks than the tour walks: it says how far it looked
    const N = 100_005, wide = new Uint8Array(12 + 8 * N + 32);
    wide.set([...chars('RIFF'), ...u32(wide.length - 8), ...chars('AVI ')]);
    for (let i = 0; i < N; i++) wide.set(chars('JUNK'), 12 + 8 * i);
    wide.set(list('movi', chunk('00db', new Array(12).fill(0))), 12 + 8 * N);
    expect(last(wide)).toContain('There is no LIST movi among the first 100,000 chunks, and this tour reads no further.');
    expect(tour(wide, 'tr').at(-1)!.say).toContain('İlk 100.000 parça arasında LIST movi yok');
    // LIST rec groups inside movi are counted as what they are
    const rec = new Uint8Array(riff('AVI ', list('hdrl', avih(0, 1), vids), list('movi', list('rec ', chunk('00db', new Array(16).fill(1))), list('rec ', chunk('00db', new Array(16).fill(1))))));
    expect(last(rec)).toContain('movi holds 2 chunks: 2 × 00db, plus 2 × LIST.');
    same(rec);
    const recs = new Uint8Array(riff('AVI ', list('hdrl', avih(0, 1), vids), list('movi', list('rec '), list('rec '))));
    expect(last(recs)).toContain('movi holds only 2 × LIST headers with no data chunk');
    // a file cut inside a LIST header names the list without its missing type
    expect(say(load('sample.avi').slice(0, 20))).toContainEqual(expect.stringContaining('Skip LIST at 0xC: it ends'));
    // the last idx1 entry is the last chunk of movi only when the walk reached the end of movi
    const head = riff('AVI ', list('hdrl', avih(0x10, 1), vids));
    const n = 100_005, b = new Uint8Array(head.length + 12 + 8 * n + 8 + 32);
    b.set(head);
    b.set([...chars('LIST'), ...u32(4 + 8 * n), ...chars('movi')], head.length);
    for (let p = head.length + 12; p < head.length + 12 + 8 * n; p += 8) b.set(chars('00db'), p);
    b.set(chunk('idx1', [...chars('00db'), ...u32(0x10, 4, 0), ...chars('00db'), ...u32(0x10, 4 + 8 * 99_999, 0)]), head.length + 12 + 8 * n);
    put32(b, 4, b.length - 8);
    const s = say(b);
    expect(s).toContainEqual(expect.stringContaining('Entry 2, the last: 00db at'));
    expect(s.join()).not.toContain('the last chunk in movi');
    expect(s.at(-1)).toContain('Chunk 100,000 in movi');
  });
});
