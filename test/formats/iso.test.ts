import { describe, expect, test } from 'bun:test';
import { iso, isoEntries, isoMatch } from '../../src/formats/iso';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('iso', () => {
  test('sample: system area, descriptors, path tables, both directory trees, files', async () => {
    const b = await load('iso/sample.iso');
    expect(isoMatch(b)).toBe(true);
    const m = run(iso, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'System area')?.val).toBe('zeros');
    expect(field(m, 'Volume identifier')?.val).toBe('FILEANATOMY');
    expect(field(m, 'Volume space size')?.val).toBe('29 sectors (59392 byte)');
    expect(m.fields.find((f) => f.name === 'Escape sequences' && f.val.includes('Joliet'))).toBeDefined();
    expect(m.groups.map((g) => g.name)).toContain('Directory /DOCS (Joliet)');
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.n)).toEqual([25, 23]);
  });

  test('contents: Joliet names and sizes', async () => {
    const b = await load('iso/sample.iso');
    expect(archiveEntries('ISO 9660', b)).toEqual(isoEntries(b));
    expect(isoEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['DOCS', -1, true],
      ['HELLO.TXT', 25, false],
      ['DOCS/NOTES.MD', 23, false],
    ]);
  });

  test('matcher: ISO 9660 only', async () => {
    for (const f of FORMATS) if (f.key !== 'iso') expect(isoMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('iso/sample.iso');
    for (let n = 32768; n <= b.length; n += 97) expectCoverage(run(iso, b.subarray(0, n)), n);
    for (const c of mutations(b.subarray(32768), 400)) {
      const x = new Uint8Array(b.length);
      x.set(b.subarray(0, 32768));
      x.set(c.subarray(0, b.length - 32768), 32768);
      expectCoverage(run(iso, x), x.length);
      isoEntries(x);
    }
  });

  test('Rock Ridge continuation areas are followed: names, entries, and areas that point at each other', async () => {
    const s = await load('iso/sample.iso');
    const m0 = run(iso, s);
    const at = m0.fields.find((f) => f.name.startsWith('ER'))!;
    const b = new Uint8Array(s.length + 4096);
    b.set(s);
    const dv = new DataView(b.buffer);
    const ce = (o: number, off: number, len: number) => {
      b.set([0x43, 0x45, 28, 1], o);
      dv.setUint32(o + 4, s.length / 2048, true);
      dv.setUint32(o + 12, off, true);
      dv.setUint32(o + 20, len, true);
    };
    // the root's ER entry moves to the continuation area, which holds a CE back to itself
    const n = at.n;
    expect(n).toBeGreaterThanOrEqual(28);
    const area = s.length;
    b.set(s.subarray(at.o, at.o + n), area);
    ce(area + n, 0, n + 28);
    b.fill(0, at.o, at.o + n);
    ce(at.o, 0, n + 28);
    const m = run(iso, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toContain('Continuation area');
    expect(m.fields.find((f) => f.o === area)).toMatchObject({ n, val: at.val });
    expect(m.fields.find((f) => f.o === at.o)?.val).toBe(`sector ${s.length / 2048}, offset 0, ${n + 28} byte`);
    // the zeros after it lie past this volume's end; with the size raised to the file's end they belong to the volume
    expect(m.fields.at(-1)?.k).toBe('gap');
    dv.setUint32(16 * 2048 + 80, b.length / 2048, true);
    const whole = run(iso, b);
    expect(whole.fields.at(-1)).toMatchObject({ name: 'Volume padding', o: area + n + 28 });
    expect(diagnose(whole, b, translator('en'))).toMatchObject({ status: 'healthy', findings: [] });
    expect(parse(b).tour!.map((x) => x.say).join()).toContain('in the continuation area at ' + '0x' + area.toString(16).toUpperCase());
    // a length past the sector is clipped to it, so records cannot each walk the whole file
    dv.setUint32(at.o + 20, 0xffffffff, true);
    b.set([0x4e, 0x4d, 5, 1, 0], area + 2048);
    expect(run(iso, b).fields.some((f) => f.o === area + 2048 && f.name.startsWith('NM'))).toBe(false);
    // an area past the end of the file is left alone
    dv.setUint32(at.o + 4, 0xffffff, true);
    expectCoverage(run(iso, b), b.length);
  });

  const S = 2048;
  const check = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
  const same = (b: Uint8Array) => {
    const en = parse(b);
    const tr = parse(b, 'tr');
    expectCoverage(en, b.length);
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.tour!.map((x) => [x.o, x.n])).toEqual(en.tour!.map((x) => [x.o, x.n]));
    return en;
  };
  /** The image with `n` more sectors, which its volume size counts too. */
  const grow = (s: Uint8Array, n: number) => {
    const b = new Uint8Array(s.length + n * S);
    b.set(s);
    for (let q = 16; b[q * S] !== 255; q++) if (b[q * S] === 1 || b[q * S] === 2) {
      new DataView(b.buffer).setUint32(q * S + 80, b.length / S, true);
      new DataView(b.buffer).setUint32(q * S + 84, b.length / S);
    }
    return b;
  };
  const text = (b: Uint8Array, o: number, s: string) => b.set(new TextEncoder().encode(s), o);
  /** Moves every sector from `from` on by n sectors and mends the numbers that point there. */
  const shift = (s: Uint8Array, from: number, n: number, back = 0) => {
    const m = run(iso, s);
    const x = s.slice();
    const dv = new DataView(x.buffer);
    for (const f of m.fields) if (f.name === 'Extent location') {
      const v = dv.getUint32(f.o, true) + n;
      dv.setUint32(f.o, v, true);
      dv.setUint32(f.o + 4, v);
    } else if (f.name === 'L path table') dv.setUint32(f.o, dv.getUint32(f.o, true) + n, true);
    else if (f.name === 'M path table') dv.setUint32(f.o, dv.getUint32(f.o) + n);
    const b = new Uint8Array(s.length + n * S - back * S);
    b.set(x.subarray(back * S, from * S));
    b.set(x.subarray(from * S), (from + n - back) * S);
    return b;
  };

  test('the note a mastering program leaves after the terminator has a name; other bytes there stay suspicious', async () => {
    const b = grow(shift(await load('iso/sample.iso'), 19, 1), 0);
    text(b, 19 * S, 'MKI Mon Jan  1 00:00:00 2024.tool 1.0 -o a.iso');
    const m = same(b);
    expect(field(m, 'Mastering note')).toMatchObject({ o: 19 * S, val: 'MKI Mon Jan  1 00:00:00 2024.tool 1.0 -o a.iso' });
    expect(check(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(m.tour!.map((x) => x.say).join()).toContain('Sector 19 holds text');
    // mkisofs can put a line break in the text and a value in the last two bytes
    b[19 * S + 28] = 10;
    b[20 * S - 2] = 183;
    b[20 * S - 1] = 244;
    expect(field(same(b), 'End value of the note')?.val).toBe('0xB7F4');
    expect(check(b).status).toBe('healthy');
    b[20 * S - 9] = 7;
    expect(check(b).status).toBe('suspicious');
  });

  test('El Torito: every catalog entry is a field and every boot image is mapped', async () => {
    const s = await load('iso/presets/eltorito.iso');
    const b = grow(s, 6);
    const dv = new DataView(b.buffer);
    const cat = dv.getUint32(17 * S + 71, true) * S;
    const z = s.length / S;
    b.set([0x91, 0xef, 1, 0], cat + 64);
    b.set([0x88, 0, 0, 0, 0, 0, 9, 0], cat + 96);
    dv.setUint32(cat + 104, z + 1, true);
    b.fill(0xeb, (z + 1) * S, (z + 1) * S + 9 * 512);
    const m = same(b);
    expect(field(m, 'Validation entry')?.val).toBe('platform 0 (80x86)');
    expect(field(m, 'Default entry')?.val).toBe('bootable · no emulation · 4 × 512 · sector 24');
    expect(field(m, 'Section header')?.val).toBe('platform 239 (EFI) · entries: 1');
    expect(field(m, 'Section entry')?.val).toBe(`bootable · no emulation · 9 × 512 · sector ${z + 1}`);
    expect(field(m, 'Boot image')).toMatchObject({ o: (z + 1) * S, n: 9 * 512, val: '4608 byte' });
    expect(check(b).status).toBe('healthy');
    expect(m.tour!.map((x) => x.say).join()).toContain('platform 239 (EFI)');
    // a count that reaches past the end of the file is a cut; one that reaches into a file ends there
    dv.setUint16(cat + 102, 900, true);
    expect(check(b).status).toBe('broken');
    dv.setUint32(cat + 104, 18, true);
    same(b);
  });

  test('UDF next to ISO 9660 and further sessions are named; unknown bytes stay suspicious', async () => {
    const s = await load('iso/sample.iso');
    const vol = shift(s, 19, 3);
    ['BEA01', 'NSR02', 'TEA01'].forEach((id, i) => { text(vol, (19 + i) * S + 1, id); vol[(19 + i) * S + 6] = 1; });
    const b = grow(vol, 8);
    const at = vol.length / S;
    const tag = (o: number, id: number, body: number[]) => {
      const crc = body.reduce((c, x) => { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; return c; }, 0);
      const t = [id & 255, id >> 8, 2, 0, 0, 0, 0, 0, crc & 255, crc >> 8, body.length, 0, 0, 0, 0, 0];
      t[4] = t.reduce((a, x) => a + x, 0) & 255;
      b.set([...t, ...body], o);
    };
    tag((at + 1) * S, 1, [1, 2, 3]);
    tag((at + 2) * S, 2, [9]);
    tag((at + 3) * S, 2, [9]);
    // a directory whose entries cross into the next sector, where no tag starts
    for (let i = 0; i < 60; i++) tag((at + 4) * S + i * 44, 257, [...new Array(3).fill(0), 5, ...new Array(23).fill(i)].fill(0, 20, 22));
    const m = same(b);
    expect(m.fields.filter((f) => f.name === 'Volume recognition descriptor').map((f) => f.val)).toEqual(['BEA01', 'NSR02', 'TEA01']);
    expect(field(m, 'Anchor volume descriptor pointer')).toMatchObject({ o: (at + 2) * S, n: 2 * S });
    expect(field(m, 'File identifier descriptors')).toMatchObject({ o: (at + 4) * S, n: 2 * S });
    expect(check(b).status).toBe('healthy');
    expect(m.tour!.map((x) => x.say).join()).toContain('also holds a UDF file system');
    b.fill(0x5a, (at + 6) * S, (at + 7) * S);
    expect(check(b).status).toBe('suspicious');
    b.fill(0, (at + 6) * S, (at + 7) * S);
    b[(at + 1) * S + 17]! ^= 1; // the CRC of the tag no longer matches
    expect(check(b).status).toBe('suspicious');
  });

  test('a second session: its descriptors, path tables, trees and files are mapped', async () => {
    const s = await load('iso/sample.iso');
    const n = s.length / S;
    const b = new Uint8Array(s.length * 2);
    b.set(s);
    b.set(shift(s, 0, n).subarray(s.length), s.length);
    const m = same(b);
    expect(m.groups.map((g) => g.name)).toContain('Primary volume descriptor · set 2');
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.o)).toEqual([27, 28, 27 + n, 28 + n].map((x) => x * S));
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(check(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(m.tour!.map((x) => x.say).join()).toContain(`Another descriptor set starts at sector ${n + 16}`);
    // a root that does not name its own sector is not walked
    new DataView(b.buffer).setUint32((n + 16) * S + 158, n + 3, true);
    same(b);
  });

  test('entries: extents of one file are joined, and Joliet names lose the version number', async () => {
    const b = (await load('iso/presets/plain.iso')).slice();
    const recs = run(iso, b).fields.filter((f) => f.name === 'File identifier' && f.o >= 20 * S && f.o < 21 * S);
    const rec = recs.find((f) => f.val.startsWith('HELLO'))!.o - 33;
    const n = b[rec]!;
    b[rec + 25] = 0x80;
    new DataView(b.buffer).setUint32(rec + 10, 2048, true);
    b.copyWithin(rec + n, rec, rec + n);
    b[rec + n + 25] = 0;
    new DataView(b.buffer).setUint32(rec + n + 10, 5, true);
    expect(isoEntries(b).filter((e) => !e.dir && !e.path.includes('/'))).toEqual([expect.objectContaining({ path: 'HELLO.TXT', size: 2053 })]);

    const j = (await load('iso/sample.iso')).slice();
    const f = run(iso, j).fields.find((x) => x.name === 'File identifier' && x.val === 'HELLO.TXT')!;
    const joliet = run(iso, j).fields.filter((x) => x.name === 'File identifier' && x.val.startsWith('HELLO') && x.n === 18)[0] ?? f;
    [...'HELLO.X;1'].forEach((c, i) => (j[joliet.o + 2 * i + 1] = c.charCodeAt(0)));
    expect(isoEntries(j).map((e) => e.path)).toContain('HELLO.X');
  });

  test('many descriptor sets and tags stay fast', async () => {
    const s = await load('iso/sample.iso');
    const b = new Uint8Array(20 << 20);
    b.set(s);
    for (let o = s.length; o + S <= b.length; o += S) b.set(s.subarray(16 * S, 17 * S), o);
    const t0 = performance.now();
    expectCoverage(parse(b), b.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('sessions whose records share one long continuation chain stay fast', () => {
    const [sets, records, per] = [16, 20_000, 33];
    const chain = 18 + sets * 2;
    const roots = chain + 32;
    const dir = roots + sets + 1;
    const n = Math.ceil(records / per);
    const b = new Uint8Array((dir + n) * S);
    const v = new DataView(b.buffer);
    const rec = (p: number, len: number, extent: number, size: number, name: number, isDir = true) => {
      b[p] = len;
      v.setUint32(p + 2, extent, true);
      v.setUint32(p + 10, size, true);
      b.set([isDir ? 2 : 0], p + 25);
      b.set([1, name], p + 32);
    };
    const next = (p: number, sector: number) => {
      b.set([0x43, 0x45, 28, 1], p);
      v.setUint32(p + 4, sector, true);
      v.setUint32(p + 20, S, true);
    };
    for (let k = 0; k <= sets; k++) {
      const s = 16 + 2 * k;
      for (const [q, type] of [[s, 1], [s + 1, 255]] as const) {
        b[q * S] = type;
        text(b, q * S + 1, 'CD001\x01');
      }
      rec(s * S + 156, 34, roots + k, S, 0);
      [0, 1].forEach((name) => rec((roots + k) * S + 34 * name, 34, roots + k, S, name));
      rec((roots + k) * S + 68, 34, dir, n * S, 65);
    }
    for (let i = 0; i < 32; i++) {
      for (let p = 0; p < S - 28; p += 4) b.set([0x41, 0x41, 4, 1], (chain + i) * S + p);
      next((chain + i + 1) * S - 28, chain + i + 1);
    }
    for (let i = 0; i < records; i++) {
      const p = (dir + Math.floor(i / per)) * S + (i % per) * 62;
      rec(p, 62, 0, 0, 66, false);
      next(p + 34, chain);
    }
    const t0 = performance.now();
    expectCoverage(parse(b), b.length);
    // 0.5 s alone, over 80 s without the limits
    expect(performance.now() - t0).toBeLessThan(15000);
  }, 20_000);
});
