import { describe, expect, test } from 'bun:test';
import { parse } from '../../src/formats';
import { mp4 } from '../../src/formats/mp4';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('MP4', () => {
  test('boxes, headers and sample tables', async () => {
    const b = await load('sample.mp4');
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    const names = m.groups.map((g) => g.name);
    expect(names.slice(0, 4)).toEqual(['ftyp box', 'moov box', 'moov › mvhd box', 'moov › trak box']);
    expect(names).toContain('moov › trak › mdia › minf › stbl › stsd › avc1 › avcC box');
    expect(names.at(-1)).toBe('mdat box');
    expect(field(m, 'Major brand')?.val).toBe('isom');
    expect(field(m, 'Compatible brands')?.val).toBe('isom, iso2, avc1, mp41');
    expect(field(m, 'Timescale')?.val).toBe('1000 Hz');
    expect(field(m, 'Track ID')?.val).toBe('1');
    expect(field(m, 'Handler type')?.val).toBe('vide');
    expect(field(m, 'Compressor name')?.val).toBe('Lavc libx264');
    expect(field(m, 'Profile')?.val).toBe('66 · Baseline');
    expect(m.fields.filter((f) => f.name === 'Width').map((f) => f.val)).toEqual(['16 px', '16 px']);
    expect(m.fields.find((f) => f.name === 'Entries' && f.val.includes('×'))?.val).toBe('1 entry · 2×8192');
    expect(field(m, 'Media data')?.val).toBe('631 byte');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('sample.mp4');
    const en = run(mp4, b, 'en');
    const tr = run(mp4, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('ftyp kutusu');
    expect(tr.fields[0]!.name).toBe('Kutu boyutu');
  });

  test('every truncation stays covered', async () => {
    const b = await load('sample.mp4');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(mp4, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('sample.mp4');
    for (const c of mutations(b, 300)) expectCoverage(run(mp4, c), c.length);
  });

  test('64-bit size, size 0 and a short size', () => {
    const big = new Uint8Array(40);
    const v = new DataView(big.buffer);
    v.setUint32(0, 1);
    big.set([0x6d, 0x64, 0x61, 0x74], 4);
    v.setBigUint64(8, 1n << 40n);
    let m = run(mp4, big);
    expectCoverage(m, big.length);
    expect(field(m, 'Large size')?.val).toEndWith('TRUNCATED');
    v.setUint32(0, 0);
    m = run(mp4, big);
    expect(field(m, 'Media data')?.n).toBe(32);
    v.setUint32(0, 3);
    m = run(mp4, big);
    expectCoverage(m, big.length);
    expect(field(m, 'Invalid box')).toBeDefined();
  });

  const box = (type: string, body: ArrayLike<number>, size?: number) => {
    const a = new Uint8Array(8 + body.length);
    new DataView(a.buffer).setUint32(0, size ?? a.length);
    for (let i = 0; i < 4; i++) a[4 + i] = type.charCodeAt(i);
    a.set(body, 8);
    return a;
  };
  const cat = (...xs: Uint8Array[]) => {
    const a = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
    xs.reduce((o, x) => (a.set(x, o), o + x.length), 0);
    return a;
  };

  test('a uuid box too short for its extended type does not swallow the next box', () => {
    const b = cat(box('uuid', []), box('free', new Uint8Array(16)));
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Extended type')).toBeUndefined();
    expect(m.fields.filter((f) => f.name === 'Box type').map((f) => f.val)).toEqual(['uuid', 'free']);
  });

  test('a cut 64-bit size is mapped, not left as a gap', () => {
    const b = box('mdat', [0, 0, 0, 0], 1);
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Large size')?.val).toBe('TRUNCATED');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('signed elst media time and smhd balance', () => {
    const elst = box('elst', [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 3, 0xe8, 0xff, 0xff, 0xff, 0xff, 0, 1, 0, 0]);
    const smhd = box('smhd', [0, 0, 0, 0, 0xff, 0x80, 0, 0]);
    const m = run(mp4, cat(elst, smhd));
    expect(field(m, 'Entries')?.val).toBe('1 entry · 1000@-1');
    expect(field(m, 'Balance')?.val).toBe('-0.5');
  });

  test('QuickTime sound description version 1 keeps its child boxes', () => {
    const e = new Uint8Array(28 + 16);
    const v = new DataView(e.buffer);
    v.setUint16(6, 1);
    v.setUint16(8, 1);
    v.setUint16(16, 2);
    v.setUint16(18, 16);
    v.setUint32(24, 44100 << 16);
    const b = box('mp4a', cat(e, box('esds', [0, 0, 0, 0])));
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(field(m, 'QuickTime sound fields')?.n).toBe(16);
    expect(field(m, 'Sample rate')?.val).toBe('44100 Hz');
    expect(m.groups.at(-1)!.name).toBe('mp4a › esds box');
  });

  test('mdhd language: Macintosh code, unspecified or three letters', () => {
    const lang = (a: number, z: number) => field(run(mp4, box('mdhd', [...new Array(20).fill(0), a, z, 0, 0])), 'Language')?.val;
    expect(lang(0, 0)).toBe('0x0 · Macintosh language code 0 (English)');
    expect(lang(0, 19)).toBe('0x13 · Macintosh language code 19');
    expect(lang(0x7f, 0xff)).toBe('0x7FFF · unspecified');
    expect(lang(0x15, 0xc7)).toBe('0x15C7 · eng');
  });

  test('hdlr: component type and counted name of QuickTime, null-terminated name of ISO', () => {
    const chars = (s: string) => [...Buffer.from(s, 'latin1')];
    const hdlr = (type: string, name: string) => {
      const b = box('hdlr', [0, 0, 0, 0, ...chars(type), ...chars('vide'), ...new Array(12).fill(0), ...chars(name)]);
      const m = run(mp4, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
      return m;
    };
    expect(field(hdlr('mhlr', '\x04Test'), 'Component type')?.val).toBe('mhlr · media handler');
    expect(field(hdlr('dhlr', ''), 'Component type')?.val).toBe('dhlr · data handler');
    expect(field(hdlr('mhlr', '\x04Test'), 'Name')?.val).toBe('Test');
    expect(field(hdlr('mhlr', '\x04Test\0\0'), 'Name')?.val).toBe('Test');
    expect(field(hdlr('mhlr', 'Test\0'), 'Name')?.val).toBe('Test');
    expect(field(hdlr('\0\0\0\0', 'Test\0'), 'Name')?.val).toBe('Test');
    expect(field(hdlr('\0\0\0\0', 'Test\0'), 'Pre-defined')?.val).toBe('0');
    expect(field(hdlr('\0\0\0\0', '\x05Hello'), 'Name')?.val).toBe('Hello');
    // the first letter equals the number of bytes after it, but the string ends in a null
    expect(field(hdlr('\0\0\0\0', 'A'.repeat(65) + '\0'), 'Name')?.val).toBe('A'.repeat(65));
  });

  test('QuickTime sound description version 2 gives its rate and channels after the fixed old fields', () => {
    const e = [0, 0, 0, 0, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0x10, 0xff, 0xfe, 0, 0, 0, 1, 0, 0];
    const v2 = [0, 0, 0, 0x48, 0x40, 0xe7, 0x70, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0x7f, 0, 0, 0, ...new Array(16).fill(0)];
    const b = box('mp4a', [...e, ...v2, ...box('esds', [0, 0, 0, 0])]);
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    const vals = (name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);
    expect(vals('Channel count')).toEqual(['3 · fixed value in version 2', '6']);
    expect(vals('Sample rate')).toEqual(['0x10000 · fixed value in version 2', '48000 Hz']);
    expect(m.groups.at(-1)!.name).toBe('mp4a › esds box');
  });

  test('empty brand slots are counted, not printed', () => {
    const b = box('ftyp', [...Buffer.from('qt  \0\0\0\0qt  '), ...new Array(12).fill(0)]);
    expect(field(run(mp4, b), 'Compatible brands')).toMatchObject({ n: 16, val: 'qt · 3 empty' });
    expect(parse(b).tour![0]!.say).toContain('compatible with qt. ');
  });

  test('items of a keyed ilst show the index of their key', () => {
    const b = box('ilst', box('\0\0\0\x01', box('data', new Uint8Array(8))));
    const m = run(mp4, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'Box type').map((f) => f.val)).toEqual(['ilst', 'key 1']);
    expect(m.groups.map((g) => g.name)).toEqual(['ilst box', 'ilst › key 1 box']);
  });

  test('deep nesting stops at the depth limit', () => {
    let x = box('free', []);
    for (let i = 0; i < 40; i++) x = box('moov', x);
    const m = run(mp4, x);
    expectCoverage(m, x.length);
    expect(m.fields.at(-1)!.name).toBe('Not listed');
  });

  test('large inputs stay fast', async () => {
    const b = await load('sample.mp4');
    const huge = new Uint8Array(20 << 20);
    huge.set(b);
    new DataView(huge.buffer).setUint32(812, huge.length - 812);
    let t0 = performance.now();
    let m = run(mp4, huge);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, huge.length);
    expect(field(m, 'Media data')?.n).toBe(huge.length - 820);
    // 2.6 million empty free boxes hit MAX_BOXES
    const frees = new Uint8Array(20 << 20);
    for (let i = 0; i < frees.length; i += 8) frees.set([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65], i);
    t0 = performance.now();
    m = run(mp4, frees);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, frees.length);
    expect(m.groups.at(-1)!.name).toBe('file remainder');
  });
});
