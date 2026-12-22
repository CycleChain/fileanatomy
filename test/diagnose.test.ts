import { describe, expect, test } from 'bun:test';
import { diagnose } from '../src/core/diagnose';
import { translator } from '../src/core/i18n';
import { FORMATS, parse } from '../src/formats';
import { load, run } from './helpers';

const t = translator('en');
const check = (b: Uint8Array) => diagnose(parse(b), b, t);

describe('diagnose', () => {
  test('every sample is healthy, with at most info findings', async () => {
    for (const f of FORMATS) {
      const d = check(await load(f.sample));
      expect({ sample: f.sample, status: d.status, bad: d.findings.filter((x) => x.level !== 'info') }).toEqual({ sample: f.sample, status: 'healthy', bad: [] });
    }
  });

  for (const name of ['sample.png', 'sample.zip', 'sample.mp4', 'tone.wav', 'sample.glb', 'sample.gr2', 'tone.flac', 'hello.exe', 'sample.txt.gz', 'sample.ico', 'sample.blend'])
    test(`a truncated ${name} is broken and says so`, async () => {
      const b = await load(name);
      for (const frac of [0.3, 0.6, 0.9]) {
        const d = check(b.subarray(0, Math.floor(b.length * frac)));
        expect(d.status).toBe('broken');
        expect(d.findings.some((x) => x.why === 'cut' && x.level === 'error')).toBe(true);
        expect(d.summary).toContain('truncated');
      }
    });

  test('truncation is found in more formats, and never in a whole sample', async () => {
    const samples = [...new Set(FORMATS.map((f) => f.sample))];
    let found = 0;
    for (const s of samples) {
      const b = await load(s);
      expect({ s, status: check(b).status }).toEqual({ s, status: 'healthy' });
      if ([0.3, 0.6, 0.9].every((frac) => check(b.subarray(0, Math.floor(b.length * frac))).findings.some((x) => x.why === 'cut'))) found++;
    }
    // 11 before the clipped-field check and the gzip, FLAC and PE fixes
    expect(found).toBeGreaterThanOrEqual(16);
  });

  test('a last field clipped at the end of the file short of its stated size is truncation', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => {
      B.add(0, 4, 'hdr', 'Header');
      B.add(4, 6, 'dat', 'Bitmap', '1024 byte');
    }, b);
    const d = diagnose(m, b, t);
    expect([d.status, d.findings[0]!.why, d.findings[0]!.detail, d.findings[0]!.f]).toEqual(['broken', 'cut', '1024 bytes declared, 6 present', 1]);
    expect(diagnose(m, b, translator('tr')).findings[0]!.title).toBe('Dosya Bitmap içinde bitiyor');
    // a size field stating another structure's size is not the field's own size
    const len = run((_, B) => void B.add(0, 10, 'len', 'Size', '1024 byte'), b);
    expect(diagnose(len, b, t).status).toBe('healthy');
  });

  test('a FLAC cut at a frame boundary or inside a frame is truncation, not a checksum failure', async () => {
    const b = await load('tone.flac');
    const crc = parse(b).fields.find((f) => f.name === 'CRC-16')!;
    for (const n of [crc.o + 2, 811]) {
      const d = check(b.subarray(0, n));
      expect([n, d.status, d.summary]).toEqual([n, 'broken', 'The file looks truncated: it ends before its structure does.']);
    }
  });

  test('the missing end of the format selects the last field, not the first', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => {
      B.add(0, 4, 'sig', 'Magic');
      B.add(4, 6, 'dat', 'Body');
      B.short(10);
    }, b);
    expect(diagnose({ ...m, short: 10 }, b, t).findings[0]).toMatchObject({ why: 'cut', f: 1 });
  });

  test('past the field cap the summary does not claim the file is complete', () => {
    const b = new Uint8Array(10);
    const m = { ...run((_, B) => void B.add(0, 10, 'dat', 'Body'), b), full: true };
    expect(diagnose(m, b, t).summary).toBe('No problems in the first 200,000 fields; the rest of the file was not checked.');
    expect(diagnose(m, b, translator('tr')).summary).toBe('İlk 200.000 alanda sorun yok; dosyanın kalanı denetlenmedi.');
  });

  test('a flipped byte inside a PNG chunk fails its CRC', async () => {
    const b = (await load('sample.png')).slice();
    b[20] ^= 1; // IHDR width
    const d = check(b);
    expect(d.status).toBe('broken');
    const f = d.findings.find((x) => x.why === 'chk')!;
    expect(f.level).toBe('error');
    expect(f.o).toBe(29); // the IHDR CRC field
    expect(parse(b).fields[f.f]!.name).toBe('CRC-32');
  });

  test('a ZIP with appended garbage warns about trailing data', async () => {
    const zip = await load('sample.zip');
    const b = new Uint8Array(zip.length + 40);
    b.set(zip);
    b.fill(0x5a, zip.length);
    const d = check(b);
    expect(d.status).toBe('suspicious');
    const f = d.findings.find((x) => x.why === 'tail')!;
    expect(f.o).toBe(zip.length);
  });

  test('trailing zeros are padding, not garbage', async () => {
    const zip = await load('sample.zip');
    const b = new Uint8Array(zip.length + 40);
    b.set(zip);
    expect(check(b).status).toBe('healthy');
  });

  test('unknown bytes give an info finding and Turkish text', () => {
    const b = new Uint8Array(64).fill(7);
    const d = diagnose(parse(b, 'tr'), b, translator('tr'));
    expect(d.status).toBe('healthy');
    expect(d.findings[0]!.why).toBe('raw');
    expect(d.summary).toContain('Bilinmeyen');
  });

  test('many findings of one kind are capped and counted', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => {
      for (let i = 0; i < 10; i++) {
        B.add(i, 1, 'chk', 'CRC');
        B.bad();
      }
    }, b);
    const d = diagnose(m, b, t);
    expect(d.findings.filter((x) => x.why === 'chk').length).toBe(5);
    expect(d.findings.at(-1)!.title).toStartWith('5 more');
  });

  test('a parser that stops at its own cap, a missing optional end and an unchecked checksum are not damage', () => {
    const b = new Uint8Array(100).fill(1);
    const m = run((_, B) => {
      B.add(0, 10, 'dat', 'Body');
      B.partial('Only the first entry is shown.');
    }, b);
    expect(diagnose(m, b, t)).toMatchObject({ status: 'healthy', summary: 'No problems in the mapped part; the rest of the file was not checked.', findings: [{ why: 'full', detail: 'Only the first entry is shown.' }] });
    const s = run((_, B) => {
      B.add(0, 100, 'dat', 'Body');
      B.short(100, true);
    }, b);
    expect(diagnose(s, b, t)).toMatchObject({ status: 'suspicious', findings: [{ why: 'cut', level: 'warn' }] });
    const c = run((_, B) => {
      B.add(0, 100, 'chk', 'CheckSum', '0x1');
      B.bad('warn');
    }, b);
    expect(diagnose(c, b, t)).toMatchObject({ status: 'suspicious', findings: [{ why: 'chk', level: 'warn' }] });
  });

  test('flagged data is a checksum failure only when its value says so; an error mark breaks any kind', () => {
    const b = new Uint8Array(10);
    const one = (k: 'dat' | 'str', val: string, how?: 'error') => diagnose(run((_, B) => (B.add(0, 10, k, 'Body', val), B.bad(how)), b), b, t);
    expect(one('dat', '10 byte · CRC MISMATCH')).toMatchObject({ status: 'broken', findings: [{ why: 'chk', title: 'Checksum does not match: Body' }] });
    expect(one('dat', 'index 9')).toMatchObject({ status: 'broken', findings: [{ why: 'value', title: 'Unexpected value: Body' }] });
    expect(one('str', 'x').status).toBe('suspicious');
    expect(one('str', 'x', 'error').status).toBe('broken');
  });

  test('a clipped field keeps the size it declared', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => void B.add(4, 20, 'dat', 'Body'), b);
    expect(m.fields.at(-1)).toMatchObject({ o: 4, n: 6, cut: 20 });
    expect(diagnose(m, b, t).findings[0]!.detail).toBe('20 bytes declared, 6 present');
  });

  test('a certain cut replaces a possible one, whichever comes first', () => {
    const b = new Uint8Array(100).fill(1);
    const at = (...calls: [number, boolean?][]) => diagnose(run((_, B) => {
      B.add(0, 100, 'dat', 'Body');
      for (const [o, maybe] of calls) B.short(o, maybe);
    }, b), b, t);
    expect(at([100, true], [100]).status).toBe('broken');
    expect(at([100], [100, true]).status).toBe('broken');
    expect(at([100, true]).status).toBe('suspicious');
  });
});
