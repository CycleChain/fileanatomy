import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { ogg } from '../../src/formats/ogg';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('Ogg', () => {
  test('pages, Opus headers and page CRCs', async () => {
    const b = await load('sample.opus');
    const m = run(ogg, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Page 0', 'Page 1 · Opus', 'Page 2 · Opus']);
    const crcs = m.fields.filter((f) => f.name === 'CRC-32');
    expect(crcs).toHaveLength(3);
    for (const c of crcs) expect(c.val).toEndWith('valid');
    expect(field(m, 'Opus magic')?.val).toBe('OpusHead');
    expect(field(m, 'Channel count')?.val).toBe('1');
    expect(field(m, 'Pre-skip')?.val).toBe('312 samples');
    expect(field(m, 'Input sample rate')?.val).toBe('48000 Hz');
    expect(field(m, 'Vendor')?.val).toBe('ffmpeg');
    expect(field(m, 'Comment')?.val).toBe('encoder=Lavc libopus');
    expect(m.fields.filter((f) => f.name === 'Granule position').map((f) => f.val)).toEqual(['0', '0', '5112']);
    const packets = m.fields.filter((f) => f.name === 'Packet');
    expect(packets).toHaveLength(6);
    expect(packets[0]!.val).toBe('69 byte · TOC 0x78 · config 15 · Hybrid FB 20 ms');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a flipped byte gives a CRC mismatch', async () => {
    const b = (await load('sample.opus')).slice();
    b[200]! ^= 1;
    const crcs = run(ogg, b).fields.filter((f) => f.name === 'CRC-32');
    expect(crcs.map((c) => c.val.endsWith('MISMATCH'))).toEqual([false, false, true]);
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('sample.opus');
    const en = run(ogg, b, 'en');
    const tr = run(ogg, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Sayfa 0');
    expect(tr.fields.find((f) => f.name === 'Ön atlama')?.val).toBe('312 örnek');
  });

  test('every truncation stays covered', async () => {
    const b = await load('sample.opus');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(ogg, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('sample.opus');
    for (const c of mutations(b, 300)) expectCoverage(run(ogg, c), c.length);
  });

  test('junk before a page is skipped and left unmapped', async () => {
    const b = await load('sample.opus');
    const c = new Uint8Array(b.length + 5);
    c.set([1, 2, 0x4f, 3, 4]);
    c.set(b, 5);
    const m = run(ogg, c);
    expectCoverage(m, c.length);
    expect(m.fields[0]!.k).toBe('gap');
    expect(m.fields[0]!.n).toBe(5);
  });

  const page = (segs: number[], body: number[]) => {
    const a = new Uint8Array(27 + segs.length + body.length);
    a.set([0x4f, 0x67, 0x67, 0x53]);
    a[5] = 2;
    a[26] = segs.length;
    a.set(segs, 27);
    a.set(body, 27 + segs.length);
    return a;
  };
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

  test('a codec header is not read past the end of its packet', () => {
    // a zero-length packet followed by a 4-byte packet; the magic "OpusTags" runs past both
    const b = new Uint8Array([...page([0, 4], ascii('Opus')), ...ascii('Tags'), 0, 0, 0, 0]);
    const m = run(ogg, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Opus tags magic')).toBeUndefined();
    expect(field(m, 'Packet')?.n).toBe(4);
  });

  test('Vorbis identification header with signed bit rates', () => {
    const id = [1, ...ascii('vorbis'), 0, 0, 0, 0, 2, 0x44, 0xac, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0xf4, 1, 0, 0, 0, 0, 0, 0xb8, 1];
    const b = page([id.length], id);
    const m = run(ogg, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Vorbis identification header')?.n).toBe(7);
    expect(field(m, 'Sample rate')?.val).toBe('44100 Hz');
    expect(field(m, 'Maximum bit rate')?.val).toBe('-1 bit/s');
    expect(field(m, 'Nominal bit rate')?.val).toBe('128000 bit/s');
    expect(field(m, 'Block sizes')?.val).toBe('256 / 2048');
    expect(field(m, 'Framing bit')?.val).toBe('1');
  });

  test('20 MB of pages stays fast', async () => {
    const b = await load('sample.opus');
    const page = b.subarray(121);
    const huge = new Uint8Array(20 << 20);
    huge.set(b.subarray(0, 121));
    for (let o = 121; o + page.length <= huge.length; o += page.length) huge.set(page, o);
    const t0 = performance.now();
    const m = run(ogg, huge);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, huge.length);
    expect(m.groups.at(-1)!.name).toBe('Remaining pages');
  });

  test('whole pages without the EOS flag: a warning once audio follows the headers, an error while a packet or the headers are open', () => {
    const crc = (a: Uint8Array) => {
      let c = 0;
      for (const x of a) {
        c = (c ^ (x << 24)) >>> 0;
        for (let k = 0; k < 8; k++) c = (c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1) >>> 0;
      }
      return c;
    };
    const mk = (flags: number, seq: number, segs: number[], body: number[]) => {
      const a = page(segs, body);
      a[5] = flags;
      a[18] = seq;
      new DataView(a.buffer).setUint32(22, crc(a), true);
      return a;
    };
    const head = mk(2, 0, [19], [...ascii('OpusHead'), 1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]);
    const tags = mk(0, 1, [16], [...ascii('OpusTags'), 0, 0, 0, 0, 0, 0, 0, 0]);
    const audio = mk(0, 2, [3], [0x78, 1, 2]);
    const open = mk(0, 2, [255], new Array(255).fill(0x78));
    const check = (...p: Uint8Array[]) => {
      const b = new Uint8Array(p.flatMap((x) => [...x]));
      return diagnose(parse(b), b, translator('en'));
    };
    expect(check(head, tags, audio)).toMatchObject({ status: 'suspicious', findings: [{ level: 'warn', why: 'cut' }] });
    expect(check(head, tags, open).status).toBe('broken');
    expect(check(head, tags).status).toBe('broken');
    expect(check(head).status).toBe('broken');
    expect(check(head, tags, mk(4, 2, [3], [0x78, 1, 2])).status).toBe('healthy');
  });
});
