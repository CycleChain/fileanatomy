import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { mo, moMatch } from '../../src/formats/mo';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>, re: RegExp) => m.fields.filter((f) => re.test(f.name)).map((f) => f.val);

describe('mo', () => {
  test('sample: header, both tables, hash table, strings and the PO header', async () => {
    const b = await load('mo/sample.mo');
    expect(moMatch(b)).toBe(true);
    const m = run(mo, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Magic')?.val).toBe('0x950412DE (little-endian)');
    expect(field(m, 'Revision')?.val).toBe('0.0');
    expect(field(m, 'String count')?.val).toBe('4 strings');
    expect(field(m, 'Original table offset')?.val).toBe('0x1C');
    expect(field(m, 'Translation table offset')?.val).toBe('0x3C');
    expect(field(m, 'Hash table size')?.val).toBe('5 slots');
    expect(field(m, 'Hash table offset')?.val).toBe('0x5C');
    expect(names(m, /^Original \d+$/)).toEqual(['""', '"Hello"', '"Open file"', '"Thank you"']);
    expect(names(m, /^Translation [1-3]$/)).toEqual(['"Merhaba"', '"Dosya aç"', '"Teşekkürler"']);
    expect(field(m, 'Original 1 length')?.val).toBe('5 byte');
    expect(field(m, 'Original 1 offset')?.val).toBe('0x71 · "Hello"');
    expect(m.fields.filter((f) => f.name.startsWith('Hash slot'))).toHaveLength(5);
    expect(field(m, 'Last-Translator')?.val).toBe('File Anatomy');
    expect(field(m, 'Content-Type')?.val).toBe('text/plain; charset=UTF-8');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Original strings table', 'Translations table', 'Hash table', 'Original strings', 'PO header', 'Translations']);
  });

  test('big-endian file maps the same values', async () => {
    const b = await load('mo/presets/big-endian.mo');
    expect(moMatch(b)).toBe(true);
    const m = run(mo, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Magic')?.val).toBe('0x950412DE (big-endian)');
    expect(names(m, /^Translation [1-3]$/)).toEqual(['"Merhaba"', '"Dosya aç"', '"Teşekkürler"']);
  });

  test('plural forms and a file with no hash table', async () => {
    const p = await load('mo/presets/plural.mo');
    const m = run(mo, p);
    expectCoverage(m, p.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(names(m, /^Original \d+$/)).toContain('"%d file" | plural "%d files"');
    expect(names(m, /^Translation \d+$/)).toContain('"%d dosya" | "%d dosya"');
    expect(field(m, 'Plural-Forms')?.val).toBe('nplurals=2; plural=(n != 1);');
    const n = await load('mo/presets/no-hash.mo');
    const mn = run(mo, n);
    expectCoverage(mn, n.length);
    expect(field(mn, 'Hash table size')?.val).toBe('0 slots');
    expect(mn.groups.map((g) => g.name)).not.toContain('Hash table');
  });

  test('offsets past the end and overlapping strings', async () => {
    const b = (await load('mo/sample.mo')).slice();
    const v = new DataView(b.buffer);
    v.setUint32(0x3c + 8 + 4, 0xffff, true); // translation 1 offset
    v.setUint32(0x1c + 3 * 8 + 4, 0x72, true); // original 3 starts inside "Hello"
    const m = run(mo, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Translation 1 offset')?.bad).toBe('eof');
    expect(field(m, 'Original 3 offset')?.val).toStartWith('0x72 · "ello"');
  });

  test('strings decode in the charset the PO header names', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const parts = [enc('Content-Type: text/plain; charset=ISO-8859-9\n'), enc('Thanks'), Uint8Array.from([0x54, 0x65, 0xfe, 0x65, 0x6b, 0x6b, 0xfc, 0x72, 0x6c, 0x65, 0x72])];
    const b = new Uint8Array(60 + parts.reduce((n, x) => n + x.length + 1, 0) + 1);
    const v = new DataView(b.buffer);
    [0x950412de, 0, 2, 28, 44].forEach((x, i) => v.setUint32(i * 4, x, true));
    let p = 60;
    const offs = parts.map((x) => (b.set(x, p), (p += x.length + 1) - x.length - 1));
    // original 0 is the empty msgid (the last byte), original 1 "Thanks"; translation 0 the header, 1 "Teşekkürler"
    [0, b.length - 1, 6, offs[1]!, parts[0]!.length, offs[0]!, parts[2]!.length, offs[2]!].forEach((x, i) => v.setUint32(28 + i * 4, x, true));
    const m = run(mo, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Translation 1')?.val).toBe('"Teşekkürler"');
  });

  test('an empty catalog is healthy: its table offsets may be the end of the file', () => {
    const b = new Uint8Array(28);
    const v = new DataView(b.buffer);
    [0x950412de, 0, 0, 28, 28, 0, 0].forEach((x, i) => v.setUint32(i * 4, x, true));
    const status = () => diagnose(run(mo, b), b, translator('en')).status;
    expect(status()).toBe('healthy');
    v.setUint32(8, 1, true);
    expect(status()).toBe('broken');
  });

  test('a string cut at 256 bytes ends in an ellipsis, not in half a character', () => {
    const str = new TextEncoder().encode('a' + 'é'.repeat(200));
    const b = new Uint8Array(28 + 16 + 2 + str.length + 1);
    const v = new DataView(b.buffer);
    [0x950412de, 0, 1, 28, 36, 0, 0, 1, 44, str.length, 46].forEach((x, i) => v.setUint32(i * 4, x, true));
    b[44] = 0x6b;
    b.set(str, 46);
    const m = run(mo, b);
    expect(field(m, 'Translation 0')?.val).toBe(`"a${'é'.repeat(127)}…"`);
    expect(JSON.stringify(m)).not.toContain('\ufffd');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('mo/sample.mo');
    expect(moMatch(b.subarray(0, 20))).toBe(false);
    const bad = b.slice();
    bad[6] = 9; // major revision 9
    expect(moMatch(bad)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'mo') expect(moMatch(await load(f.sample))).toBe(false);
  });

  test('truncation, mutations and Turkish keep coverage and offsets', async () => {
    for (const s of ['mo/sample.mo', 'mo/presets/big-endian.mo', 'mo/presets/plural.mo']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(mo, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(mo, c), c.length);
      const en = run(mo, b);
      const tr = run(mo, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      expect(tr.groups[0]?.name).toBe('Başlık');
    }
  });
});
