import { describe, expect, test } from 'bun:test';
import { FORMATS, parse } from '../src/formats';
import { expectCoverage, field, load, mutations } from './helpers';
import { translator } from '../src/core/i18n';
import { builder, MAX_FIELDS } from '../src/core/model';
import { hexView, ribbon, RIBBON_MAX, ribbonStep } from '../src/view/render';

describe('samples', () => {
  test('PNG: chunks, IHDR and CRCs', async () => {
    const b = await load('sample.png');
    const m = parse(b);
    expect(m.fmt).toBe('PNG');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['PNG signature', 'IHDR chunk', 'tEXt chunk', 'IDAT chunk', 'IEND chunk']);
    expect(field(m, 'Width')?.val).toBe('4 px');
    const crcs = m.fields.filter((f) => f.name === 'CRC-32');
    expect(crcs).toHaveLength(4);
    for (const c of crcs) expect(c.val).toEndWith('valid');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('ZIP: local headers, central directory, EOCD', async () => {
    const b = await load('sample.zip');
    const m = parse(b);
    expect(m.fmt).toBe('ZIP');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Local file · hello.txt',
      'Local file · notes/readme.md',
      'Central directory · hello.txt',
      'Central directory · notes/readme.md',
      'End of central directory (EOCD)',
    ]);
    expect(field(m, 'File data')?.val).toBe('17 byte · CRC valid');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('ELF: header, program header, sections', async () => {
    const b = await load('exit42.elf');
    const m = parse(b);
    expect(m.fmt).toBe('ELF');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(field(m, 'e_machine')?.val).toBe('62 · x86-64');
    expect(field(m, 'e_entry')?.val).toBe('0x400078');
    expect(field(m, '.text')?.n).toBe(12);
    expect(field(m, '.shstrtab')?.val).toBe('.text · .shstrtab');
    // only the alignment padding before the section header table is unexplained
    expect(m.fields.filter((f) => f.k === 'gap').map((f) => f.n)).toEqual([3]);
  });

  test('Turkish gives the same structure with Turkish text', async () => {
    for (const { sample } of FORMATS) {
      const b = await load(sample);
      const en = parse(b, 'en');
      const tr = parse(b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    }
    const m = parse(await load('sample.png'), 'tr');
    expect(m.groups[1]!.name).toBe('IHDR bloğu');
    expect(field(m, 'Genişlik')?.val).toBe('4 px');
  });
});

describe('hostile input', () => {
  test('every sample is detected as its own format', async () => {
    for (const f of FORMATS) {
      const m = parse(await load(f.sample));
      expect(m.fmt).toBe(f.name);
      expect(m.err).toBe('');
    }
  });

  test('every truncation of every sample parses without throwing and stays covered', async () => {
    for (const { sample } of FORMATS) {
      const b = await load(sample);
      // large samples: check every byte of the first 4 KB, then every 61st length
      for (let n = 0; n <= b.length; n += n < 4096 ? 1 : 61) {
        const m = parse(b.subarray(0, n));
        expectCoverage(m, n);
        expect(m.err).not.toStartWith('Parsing stopped');
      }
    }
  }, 90_000); // every format at hundreds of cut points: about 30 s of work on its own

  test('corrupted samples never hang or throw out of a parser', async () => {
    for (const { sample } of FORMATS) {
      const b = await load(sample);
      for (const c of mutations(b, 300)) expectCoverage(parse(c), c.length);
    }
  }, 20000); // 300 mutations of every format's sample: the sum grows with each format, a hang still trips this

  test('unknown formats become one raw region', () => {
    const b = new Uint8Array([0x42, 0x5a, 0x68, 0x39, 0x31, 0x41, 0x59, 0x26]);
    const m = parse(b);
    expect(m.fmt).toBe('bzip2');
    expect(m.err).not.toBe('');
    expectCoverage(m, b.length);
  });

  test('a PNG chunk length past the end of the file is clamped', () => {
    const b = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xff, 0xff, 0xff, 0x49, 0x44, 0x41, 0x54, 1, 2, 3]);
    expectCoverage(parse(b), b.length);
  });

  test('file bytes are escaped in the ASCII column', () => {
    const b = new TextEncoder().encode('<img src=x onerror=alert(1)>');
    const html = hexView(parse(b), b, 0, 16, 'en');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;');
  });
});

describe('large files', () => {
  const regions = (count: number) => {
    const B = builder(translator('en'));
    for (let i = 0; i < count; i++) {
      B.group('r' + i);
      B.add(i * 4, 4, 'dat', 'x');
    }
    return B.done(new Uint8Array(count * 4));
  };

  test('the ribbon draws at most RIBBON_MAX segments and marks the selected one', () => {
    const m = { fmt: '', err: '', ...regions(2000) };
    const html = ribbon(m, 1999);
    const step = ribbonStep(m);
    expect(html.match(/class="seg/g)!.length).toBeLessThanOrEqual(RIBBON_MAX);
    expect(html).toContain(`seg on" type=button data-g=${Math.floor(1999 / step) * step} `);
  });

  test('field count is capped and reported', () => {
    const out = regions(MAX_FIELDS + 10);
    expect(out.full).toBe(true);
    expect(out.fields.filter((f) => f.k !== 'gap')).toHaveLength(MAX_FIELDS);
  });
});
