import { expect, test } from 'bun:test';
import { load, parseWith, sampleBytes } from '../scripts/check-ksy';
import { FORMATS } from '../src/formats';

for (const f of FORMATS) {
  test(`${f.key}: the Kaitai spec compiles and parses the sample; the ImHex pattern exists`, async () => {
    const dir = `samples/${f.key}/${f.key}`;
    expect(await Bun.file(`${dir}.hexpat`).exists()).toBe(true);
    const root = parseWith(await load(await Bun.file(`${dir}.ksy`).text()), await sampleBytes(f.sample));
    expect(Object.keys(root).some((k) => !k.startsWith('_'))).toBe(true);
  });
}

const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u32 = (n: number) => String.fromCharCode(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const chunk = (id: string, data: string, n = data.length) => id + u32(n) + data;
const riff = (body: string, n = body.length + 4) => latin(`RIFF${u32(n)}WAVE${body}`);
const read = async (key: string, b: Uint8Array): Promise<any> => parseWith(await load(await Bun.file(`samples/${key}/${key}.ksy`).text()), b);
const FMT = chunk('fmt ', '\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0');

test('wav.ksy: pad byte present and left out, appended data, sizes of a stream and of a cut file', async () => {
  const ids = (k: any) => k.chunks.map((c: any) => [c.id.trim(), c.body.length ?? -1, !!c.pad]);
  expect(ids(await read('wav', riff(FMT + chunk('data', 'abc') + '\0' + chunk('JUNK', 'xy'))))).toEqual([['fmt', -1, false], ['data', 3, true], ['JUNK', 2, false]]);
  expect(ids(await read('wav', riff(FMT + chunk('data', 'abc') + chunk('JUNK', 'xy'))))).toEqual([['fmt', -1, false], ['data', 3, false], ['JUNK', 2, false]]);
  const appended = await read('wav', latin(String.fromCharCode(...riff(FMT + chunk('data', 'ab'))) + 'appended text'));
  expect(ids(appended)).toEqual([['fmt', -1, false], ['data', 2, false]]);
  expect(appended.trailing.length).toBe(13);
  expect(ids(await read('wav', riff(FMT + chunk('data', 'abcd', 0xffffffff), 0xffffffff)))[1]).toEqual(['data', 4, false]);
  expect(ids(await read('wav', riff(FMT + chunk('data', 'abcd', 100), 136)))[1]).toEqual(['data', 4, false]);
  expect((await read('wav', riff(''))).chunks).toBeUndefined();
});

test('wav.ksy: WAVE_FORMAT_EXTENSIBLE and the ADPCM extension', async () => {
  // the 5.1 preset: 24-bit PCM, mask 0x3F
  const x = (await read('wav', await sampleBytes('wav/presets/extensible-5.1.wav'))).chunks[0].body;
  expect([x.formatTag, x.cbSize, x.extensible.validBitsPerSample, x.extensible.channelMask.value, x.codec]).toEqual([0xfffe, 22, 24, 0x3f, 1]);
  expect([x.extensible.channelMask.backRight, x.extensible.channelMask.sideLeft, x.extensible.subFormat.isFormatTag]).toEqual([true, false, true]);
  const a = (await read('wav', await sampleBytes('wav/presets/ima-adpcm.wav'))).chunks[0].body;
  // IMA ADPCM: (block align - 4 per channel) * 8 / (4 bits * channels) + 1
  expect(a.samplesPerBlock).toBe(((a.blockAlign - 4 * a.channels) * 8) / (4 * a.channels) + 1);
});

test('rf64.ksy: sizes from ds64, from its table, and of a stream; wav.ksy: bext', async () => {
  const sizes = async (p: string) => (await read('rf64', await sampleBytes(`rf64/${p}`))).chunks.map((c: any) => [c.id.trim(), c.lenBody]);
  expect(await sizes('sample.wav')).toEqual([['bext', 645], ['fmt', 16], ['data', 800]]);
  expect(await sizes('presets/size-table.wav')).toEqual([['fmt', 16], ['data', 960], ['axml', 447]]);
  const u64 = (n: number) => u32(n) + u32(0);
  const stream = latin(`RF64${u32(0xffffffff)}WAVE${chunk('ds64', u64(0) + u64(0) + u64(0) + u32(0))}${FMT}${chunk('data', 'abcd', 0xffffffff)}`);
  expect((await read('rf64', stream)).chunks.map((c: any) => c.lenBody)).toEqual([16, 4]);
  expect((await read('rf64', await sampleBytes('rf64/presets/bw64-adm.wav'))).chunks[1].body.entries[1].trackFormat).toBe('AT_00010002_01');
  const bext = (await read('wav', await sampleBytes('wav/presets/broadcast.wav'))).chunks[1].body;
  expect([bext.version, bext.loudness.integrated, bext.reserved.length]).toEqual([2, -2300, 180]);
});

/** A PDF with one object and a table; `eol` ends lines, `end` ends entries. */
const pdf = (eol: string, end: string, more = '', keys = '') => {
  const head = ['%PDF-1.4', '1 0 obj', '<< /Type /Catalog >>', 'endobj', ''].join(eol);
  const x = head.length;
  const table = `xref${eol}0 1${eol}0000000000 65535 f${end}1 2${eol}${String(8 + eol.length).padStart(10, '0')} 00000 n${end}0000000000 00000 n${end}`;
  return latin(`${head}${table}trailer${eol}<< /Size 3 /Root 1 0 R${keys} >>${eol}${more}startxref${eol}${x}${eol}%%EOF${eol}`);
};

test('pdf.ksy: every line end, 19-byte entries, objects never written', async () => {
  for (const [eol, end] of [['\n', ' \n'], ['\r', ' \r'], ['\r\n', '\r\n'], ['\n', '\n'], ['\r', '\r']] as const) {
    const k = await read('pdf', pdf(eol, end));
    expect(k.header.version.text).toBe('1.4');
    const { subsections, trailer } = k.xref.table;
    expect(subsections.map((s: any) => [s.firstObject.value, s.count.value, s.lenEntry])).toEqual([[0, 1, 18 + end.length], [1, 2, 18 + end.length]]);
    expect(subsections[1].entries.map((e: any) => [e.objectNumber, e.isMissing, e.isValid, e.object?.objectNumber.value])).toEqual([[1, false, true, 1], [2, true, true, undefined]]);
    expect(trailer.dictionary.text.trim()).toBe('<< /Size 3 /Root 1 0 R >>');
    expect(k.startxref.eofMarker.text).toBe('%%EOF');
  }
});

test('pdf.ksy: /Prev and /XRefStm lead to the other sections; a file without startxref has none', async () => {
  const old = String.fromCharCode(...pdf('\n', ' \n'));
  const first = old.indexOf('xref\n');
  const at = old.length;
  const b = latin(`${old}\n5 0 obj\n<< /Type /XRef /Size 6 >>\nstream\n\nendstream\nendobj\n`);
  const x = b.length;
  const k = await read('pdf', latin(`${String.fromCharCode(...b)}xref\n0 0\ntrailer\n<< /Size 6 /Prev ${first} /XRefStm ${at} >>\nstartxref\n${x}\n%%EOF\n`));
  const d = k.xref.table.trailer.dictionary;
  expect(d.prevSection.table.subsections[1].entries).toHaveLength(2);
  // the stream object stands after a line end the offset still counts
  expect(d.xrefStmSection.lead.raw.length).toBe(1);
  expect([d.xrefStmSection.stream.head.objectNumber.value, d.xrefStmSection.stream.dictionary.text.trim()]).toEqual([5, '<< /Type /XRef /Size 6 >>']);
  expect((await read('pdf', latin('%PDF-1.4\n1 0 obj\n'))).xref).toBeUndefined();
});
