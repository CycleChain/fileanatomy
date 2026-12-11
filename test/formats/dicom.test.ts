import { describe, expect, test } from 'bun:test';
import { dicom, dicomMatch } from '../../src/formats/dicom';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const group = (m: ReturnType<typeof run>, name: string) => m.groups.find((g) => g.name === name);
const value = (m: ReturnType<typeof run>, name: string) => {
  const g = group(m, name);
  return g ? m.fields[g.fs[g.fs.length - 1]!]!.val : undefined;
};

describe('dicom', () => {
  test('sample: preamble, DICM, file meta group, data set and pixel data', async () => {
    const b = await load('dicom/sample.dcm');
    expect(dicomMatch(b)).toBe(true);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Preamble')?.n).toBe(128);
    expect(field(m, 'DICOM prefix')?.val).toBe('DICM');
    expect(value(m, '(0002,0000) File Meta Information Group Length')).toBe('196 byte');
    expect(value(m, '(0002,0001) File Meta Information Version')).toBe('00 01');
    expect(value(m, '(0002,0010) Transfer Syntax UID')).toBe('1.2.840.10008.1.2.1 (Explicit VR Little Endian)');
    expect(value(m, '(0002,0002) Media Storage SOP Class UID')).toBe('1.2.840.10008.5.1.4.1.1.7 (Secondary Capture Image Storage)');
    expect(value(m, '(0010,0010) Patient’s Name')).toBe('ANONYMOUS');
    expect(value(m, '(0008,0060) Modality')).toBe('OT');
    expect(value(m, '(0028,0004) Photometric Interpretation')).toBe('MONOCHROME2');
    expect(value(m, '(0028,0010) Rows')).toBe('8 px');
    expect(value(m, '(0028,0100) Bits Allocated')).toBe('8 bit');
    expect(value(m, '(7FE0,0010) Pixel Data')).toBe('8 × 8 px × 8 bit · 64 byte');
    const vr = group(m, '(0002,0010) Transfer Syntax UID')!;
    expect(vr.fs.map((i) => m.fields[i]!.name)).toEqual(['Tag', 'VR', 'Length', 'Value']);
    expect(m.fields[vr.fs[1]!]!.val).toBe('UI · unique identifier');
    expect(m.groups.map((g) => g.name).slice(0, 3)).toEqual(['Preamble', '(0002,0000) File Meta Information Group Length', '(0002,0001) File Meta Information Version']);
    expect(m.groups.at(-1)!.name).toBe('(7FE0,0010) Pixel Data');
    expect(m.short).toBeUndefined();
  });

  test('presets: implicit VR, undefined-length sequence, 16-bit pixels', async () => {
    const im = await load('dicom/presets/implicit.dcm');
    const mi = run(dicom, im);
    expectCoverage(mi, im.length);
    expect(mi.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(value(mi, '(0002,0010) Transfer Syntax UID')).toBe('1.2.840.10008.1.2 (Implicit VR Little Endian)');
    const rows = group(mi, '(0028,0010) Rows')!;
    expect(rows.fs.map((i) => mi.fields[i]!.name)).toEqual(['Tag', 'Length', 'Value']);
    expect(value(mi, '(7FE0,0010) Pixel Data')).toBe('8 × 8 px × 8 bit · 64 byte');

    const sq = await load('dicom/presets/sequence.dcm');
    const ms = run(dicom, sq);
    expectCoverage(ms, sq.length);
    expect(ms.fields.some((f) => f.k === 'gap')).toBe(false);
    const names = ms.groups.map((g) => g.name);
    expect(names).toContain('(0008,1140) Referenced Image Sequence');
    expect(names).toContain('> Item 1');
    expect(names).toContain('> Item 2');
    expect(names).toContain('> (0008,1155) Referenced SOP Instance UID');
    expect(names).toContain('> Item delimiter');
    expect(names).toContain('Sequence delimiter');
    expect(field(ms, 'Item length')?.val).toBe('undefined (until an item delimiter)');
    expect(names.at(-1)).toBe('(7FE0,0010) Pixel Data');

    const w = await load('dicom/presets/16bit.dcm');
    const mw = run(dicom, w);
    expectCoverage(mw, w.length);
    expect(value(mw, '(7FE0,0010) Pixel Data')).toBe('4 × 4 px × 16 bit · 32 byte');
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('dicom/sample.dcm');
    const en = run(dicom, b);
    const tr = run(dicom, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups.map((g) => g.name)).toContain('(0010,0010) Hasta adı');
    expect(tr.fields.find((f) => f.o === 0)?.name).toBe('Önsöz (preamble)');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('dicom/sample.dcm');
    expect(dicomMatch(b.subarray(0, 131))).toBe(false);
    const noMeta = b.slice();
    noMeta[132] = 8; // first element is not in group 0002
    expect(dicomMatch(noMeta)).toBe(false);
    const noMagic = b.slice();
    noMagic[128] = 0x58;
    expect(dicomMatch(noMagic)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'dicom') expect(dicomMatch(await load(f.sample))).toBe(false);
  });

  test('a huge declared length is clamped and the file is marked short', async () => {
    const b = (await load('dicom/sample.dcm')).slice();
    const pix = b.length - 64 - 4; // 32-bit length of the pixel data
    new DataView(b.buffer).setUint32(pix, 0x7ffffff0, true);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.short).toBe(b.length);
  });

  test('encapsulated pixel data: offset table and fragments', async () => {
    const s = await load('dicom/sample.dcm');
    const head = s.subarray(0, s.length - 64 - 12);
    const tail = new Uint8Array([
      0xe0, 0x7f, 0x10, 0x00, 0x4f, 0x42, 0, 0, 0xff, 0xff, 0xff, 0xff, // (7FE0,0010) OB, undefined length
      0xfe, 0xff, 0x00, 0xe0, 0, 0, 0, 0, // empty Basic Offset Table
      0xfe, 0xff, 0x00, 0xe0, 4, 0, 0, 0, 0xff, 0xd8, 0xff, 0xd9, // one 4-byte fragment
      0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0, // sequence delimiter
    ]);
    const b = new Uint8Array(head.length + tail.length);
    b.set(head);
    b.set(tail, head.length);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.groups.slice(-4).map((g) => g.name)).toEqual(['(7FE0,0010) Pixel Data', '> Basic Offset Table', '> Fragment 1', 'Sequence delimiter']);
    expect(field(m, 'Compressed frame data')?.n).toBe(4);
    expect(m.short).toBeUndefined();
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['dicom/sample.dcm', 'dicom/presets/sequence.dcm', 'dicom/presets/implicit.dcm']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(dicom, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(dicom, c), c.length);
    }
  });
});

describe('dicom hostile nesting', () => {
  const s = load('dicom/sample.dcm');
  const withTail = async (tail: number[]) => {
    const b0 = await s;
    const ms = 144 + new DataView(b0.buffer, b0.byteOffset).getUint32(140, true);
    const b = new Uint8Array(ms + tail.length);
    b.set(b0.subarray(0, ms));
    b.set(tail, ms);
    return b;
  };

  test('200 nested undefined-length sequences keep coverage without a stack overflow', async () => {
    const tail: number[] = [];
    for (let i = 0; i < 200; i++) tail.push(0x08, 0x00, 0x40, 0x11, 0x53, 0x51, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xfe, 0xff, 0x00, 0xe0, 0xff, 0xff, 0xff, 0xff);
    const b = await withTail(tail);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.groups.some((g) => g.name.startsWith('> '.repeat(20)))).toBe(true);
    expect(field(m, 'Nested sequence')).toBeDefined();
  });
});
