import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Field, Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { loadPresets } from '../../src/site/presets';
import { expectCoverage, load } from '../helpers';

const KEYS = ['zip', 'gzip', 'tar', 'sevenzip', 'rar', 'iso', 'docx', 'xlsx', 'pptx', 'pdf'];
const en = translator('en');
const status = (b: Uint8Array) => diagnose(parse(b, 'en'), b, en).status;

/** Value of bit `at` of a flags field, read from the file in the field's byte order. */
const bit = (b: Uint8Array, f: Field, at: number) => {
  const bytes = [...b.subarray(f.o, f.o + f.n)];
  const n = (f.le ?? true ? bytes.reverse() : bytes).reduce((x, y) => x * 256n + BigInt(y), 0n);
  return Number((n >> BigInt(at)) & 1n);
};
/** The named bit of the first field called `field` (in `group`, if given), with its value. */
const named = (m: Model, b: Uint8Array, field: string, name: string, group?: string) => {
  const f = m.fields.find((x) => x.name === field && x.bits && (!group || m.groups[x.gi]!.name.startsWith(group)));
  const p = f?.bits?.find((x) => x.name === name);
  if (!f || !p) throw new Error(`no bit ${name} on ${field}`);
  return bit(b, f, p.at);
};

describe('archive and document presets', () => {
  for (const key of KEYS)
    test(`every ${key} preset parses whole and is healthy`, async () => {
      const f = FORMATS.find((x) => x.key === key)!;
      const presets = await loadPresets(key);
      expect(presets.length).toBeGreaterThanOrEqual(3);
      for (const p of presets) {
        const b = await load(`${key}/${p.file}`);
        const m = parse(b, 'en');
        expect([p.id, m.fmt, m.err]).toEqual([p.id, f.name, '']);
        expectCoverage(m, b.length);
        expect(m.fields.filter((x) => x.k === 'gap' || x.bad)).toEqual([]);
        expect(diagnose(m, b, en).findings.filter((x) => x.level !== 'info')).toEqual([]);
        expect(b.length).toBeLessThan(64 * 1024);
      }
    });
});

describe('named bits', () => {
  test('ZIP general purpose flags, attributes and version made by', async () => {
    const b = await load('zip/presets/utf8.zip');
    const m = parse(b, 'en');
    expect(named(m, b, 'General purpose flags', 'UTF-8 names', 'Central directory · belgeler/ç')).toBe(1);
    expect(named(m, b, 'General purpose flags', 'UTF-8 names', 'Central directory · belgeler/')).toBe(0); // an ASCII name
    expect(named(m, b, 'General purpose flags', 'Encrypted')).toBe(0);
    const ea = m.fields.find((x) => x.name === 'External attributes')!;
    expect(bit(b, ea, 4)).toBe(1); // the directory entry: DOS directory bit and Unix type 4
    expect(ea.bits!.find((x) => x.at === 28)!.vals![4]).toBe('directory');
    const mb = m.fields.find((x) => x.name === 'Version made by')!;
    expect(b[mb.o + 1]).toBe(3); // host system: Unix
    const enc = await load('zip/presets/encrypted.zip');
    expect(named(parse(enc, 'en'), enc, 'General purpose flags', 'Encrypted')).toBe(1);
    const st = await load('zip/presets/streamed.zip');
    expect(named(parse(st, 'en'), st, 'General purpose flags', 'Data descriptor')).toBe(1);
  });

  test('OOXML packages keep the ZIP bits', async () => {
    const b = await load('docx/sample.docx');
    const m = parse(b, 'en');
    expect(m.fields.find((x) => x.name === 'General purpose flags')?.bits?.length).toBeGreaterThan(5);
    expect(parse(b, 'tr').fields.find((x) => x.name === 'Genel amaçlı bayraklar')?.bits?.[0]?.name).toBe('Şifreli');
  });

  test('gzip FLG', async () => {
    const b = await load('gzip/sample.txt.gz');
    const m = parse(b, 'en');
    expect(['FTEXT', 'FHCRC', 'FEXTRA', 'FNAME', 'FCOMMENT'].map((n) => named(m, b, 'Flags (FLG)', n))).toEqual([0, 1, 1, 1, 1]);
    const n = await load('gzip/presets/noname.gz');
    expect(named(parse(n, 'en'), n, 'Flags (FLG)', 'FNAME')).toBe(0);
  });

  test('RAR 5 and RAR 4 header flags', async () => {
    const b = await load('rar/presets/rar5-extra.rar');
    const m = parse(b, 'en');
    expect(named(m, b, 'Header flags', 'Extra area', 'File header')).toBe(1);
    expect(named(m, b, 'File flags', 'CRC32')).toBe(1);
    const r4 = await load('rar/presets/rar4.rar');
    const m4 = parse(r4, 'en');
    const dir = m4.fields.find((x) => x.name === 'Header flags' && m4.groups[x.gi]!.name === 'File header')!;
    const dict = dir.bits!.find((x) => x.name === 'Dictionary')!;
    expect([dict.at, dict.w, (r4[dir.o]! >> 5) & 7, dict.vals![7]]).toEqual([5, 3, 7, 'directory']);
    expect(bit(r4, dir, 15)).toBe(1); // long block: packed data follows
  });

  test('ISO 9660 file flags and the Joliet volume flags', async () => {
    const b = await load('iso/sample.iso');
    const m = parse(b, 'en');
    expect(named(m, b, 'File flags', 'Directory', 'Primary volume descriptor')).toBe(1); // the root record
    const file = m.fields.find((x) => x.name === 'File flags' && m.groups[x.gi]!.name.startsWith('Directory') && !bit(b, x, 1));
    expect(file).toBeDefined();
    expect(m.fields.find((x) => x.name === 'Volume flags' && m.groups[x.gi]!.name.includes('Joliet'))?.bits?.[0]?.at).toBe(0);
    expect(m.fields.find((x) => x.name === 'Volume flags' && m.groups[x.gi]!.name.startsWith('Primary'))?.bits).toBeUndefined();
  });
});

describe('truncation', () => {
  // an ISO cut before byte 32774 has no "CD001" left, so it is not recognised as ISO at all
  const cuts: Record<string, number[]> = { tar: [30, 60, 90], sevenzip: [30, 60, 90], rar: [30, 60, 90], iso: [60, 90], pdf: [30, 60, 90] };
  for (const [key, pcs] of Object.entries(cuts))
    test(`${key}: the whole sample is healthy, cut at ${pcs.join('/')}% it is broken`, async () => {
      const b = await load(FORMATS.find((x) => x.key === key)!.sample);
      expect(status(b)).toBe('healthy');
      for (const pc of pcs) expect([pc, status(b.subarray(0, Math.floor((b.length * pc) / 100)))]).toEqual([pc, 'broken']);
    });

  test('presets with an end marker are broken when it is cut off', async () => {
    for (const p of ['tar/presets/pax.tar', 'rar/presets/rar4.rar', 'pdf/presets/update.pdf', 'iso/presets/eltorito.iso', 'sevenzip/presets/encrypted.7z']) {
      const b = await load(p);
      expect([p, status(b.subarray(0, Math.floor(b.length * 0.9)))]).toEqual([p, 'broken']);
    }
  });

  test('PDF: an update without its own %%EOF is cut, data after a complete file is not', async () => {
    const b = await load('pdf/presets/update.pdf');
    const cut = b.subarray(0, b.length - 6);
    expect(parse(cut, 'en').short).toBe(cut.length);
    expect(status(b)).toBe('healthy');
  });
});
