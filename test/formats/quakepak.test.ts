import { describe, expect, test } from 'bun:test';
import { quakepak, quakepakMatch } from '../../src/formats/quakepak';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const vals = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));

describe('quakepak', () => {
  test('sample: header, three files grouped by path, directory at the end', async () => {
    const b = await load('quakepak/sample.pak');
    expect(quakepakMatch(b)).toBe(true);
    const m = run(quakepak, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Magic')?.val).toBe('PACK');
    expect(field(m, 'Directory offset')?.val).toBe('0x85');
    expect(field(m, 'Directory length')?.val).toBe('192 byte · 3 entries');
    expect(vals(m, /^Entry \d+ name$/)).toEqual(['progs/readme.txt', 'maps/test.ent', 'scripts/hello.cfg']);
    expect(vals(m, /^Entry \d+ offset$/)).toEqual(['0xC', '0x3B', '0x6D']);
    expect(vals(m, /^Entry \d+ size$/)).toEqual(['47 byte', '50 byte', '24 byte']);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'progs/readme.txt', 'maps/test.ent', 'scripts/hello.cfg', 'Directory']);
    expect(vals(m, /^File data$/)[2]).toBe('24 byte · "echo \\"hello from a PAK\\"\\n"');
  });

  test('directory right after the header and an empty archive', async () => {
    const d = await load('quakepak/presets/dir-first.pak');
    expect(quakepakMatch(d)).toBe(true);
    const m = run(quakepak, d);
    expectCoverage(m, d.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Directory offset')?.val).toBe('0xC');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Directory', 'progs/readme.txt', 'maps/test.ent', 'scripts/hello.cfg']);
    const e = await load('quakepak/presets/empty.pak');
    expect(quakepakMatch(e)).toBe(true);
    const me = run(quakepak, e);
    expectCoverage(me, e.length);
    expect(field(me, 'Directory length')?.val).toBe('0 byte · 0 entries');
    expect(me.groups.map((g) => g.name)).toEqual(['Header']);
  });

  test('bad offsets, unreferenced bytes and trailing data', async () => {
    const b = (await load('quakepak/sample.pak')).slice();
    new DataView(b.buffer).setUint32(0x85 + 64 + 56, 0xffff, true); // entry 1 offset past the end
    const m = run(quakepak, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Entry 1 offset')?.bad).toBe('eof');
    expect(field(m, 'Unreferenced bytes')?.val).toBe('50 byte');
    const s = await load('quakepak/sample.pak');
    const t = new Uint8Array(s.length + 5);
    t.set(s);
    const mt = run(quakepak, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.name).toBe('Trailing data');
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('quakepak/sample.pak');
    expect(quakepakMatch(b.subarray(0, 11))).toBe(false);
    const odd = b.slice();
    odd[8] = 0xc1; // directory length not a multiple of 64
    expect(quakepakMatch(odd)).toBe(false);
    // a git packfile: PACK, version 2 and object count 3, big-endian
    expect(quakepakMatch(Uint8Array.from([0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 3, ...new Array(64).fill(0)]))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'quakepak') expect(quakepakMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of ['quakepak/sample.pak', 'quakepak/presets/dir-first.pak', 'quakepak/presets/empty.pak']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(quakepak, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(quakepak, c), c.length);
      const en = run(quakepak, b);
      const tr = run(quakepak, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Başlık');
    }
  });

  test('a PAK cut anywhere after its header is recognised and broken; Git packs and text are not claimed', () => {
    const b = new Uint8Array(176);
    const d = new DataView(b.buffer);
    const e = new TextEncoder();
    b.set(e.encode('PACK'));
    d.setUint32(4, 112, true);
    d.setUint32(8, 64, true);
    b.set(e.encode('a.txt'), 112);
    d.setUint32(168, 12, true);
    d.setUint32(172, 100, true);
    expect(verdict(b).status).toBe('healthy');
    for (let n = 12; n < b.length; n++) {
      const c = b.subarray(0, n);
      expect([n, parse(c).fmt, verdict(c).status, verdict(c).summary]).toEqual([n, 'Quake PAK', 'broken', 'The file looks truncated: it ends before its structure does.']);
      expectCoverage(run(quakepak, c), n);
      expect(run(quakepak, c).fields.some((f) => f.tail)).toBe(false);
    }
    for (const v of [2, 3]) expect(quakepakMatch(Uint8Array.from([...e.encode('PACK'), 0, 0, 0, v, 0, 0, 1, 0, ...new Array(64).fill(0)]))).toBe(false);
    expect(quakepakMatch(e.encode('PACK my box with @@@@ jugs'))).toBe(false);
  });
});
