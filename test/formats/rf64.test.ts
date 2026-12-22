import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { wav } from '../../src/formats/wav';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FF = 0xffffffff;
const le = (x: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(x / 256 ** i) & 255);
const chars = (s: string) => [...Buffer.from(s, 'latin1')];
const chunk = (id: string, data: number[], size = data.length) => [...chars(id), ...le(size, 4), ...data, ...(data.length & 1 ? [0] : [])];
const FMT = chunk('fmt ', [...le(1, 2), ...le(1, 2), ...le(8000, 4), ...le(8000, 4), ...le(1, 2), ...le(8, 2)]);
/** ds64 as EBU Tech 3306 lays it out: three 64-bit values, the table length, the table. */
const ds64 = (riff: number, data: number, samples: number, table: [string, number][] = [], count = table.length) => chunk('ds64', [...le(riff, 8), ...le(data, 8), ...le(samples, 8), ...le(count, 4), ...table.flatMap(([id, n]) => [...chars(id), ...le(n, 8)])]);
const file = (id: string, chunks: number[][], size = FF) => new Uint8Array([...chars(id), ...le(size, 4), ...chars('WAVE'), ...chunks.flat()]);
const check = (b: Uint8Array) => diagnose(run(wav, b), b, translator('en'));
const ids = (b: Uint8Array) => run(wav, b).fields.filter((f) => f.name === 'Chunk ID').map((f) => f.val);

describe('RF64 / BW64', () => {
  test('sample: sizes come from ds64; bext is read field by field', async () => {
    const b = await load('rf64/sample.wav');
    const m = parse(b, 'en');
    expect([m.fmt, m.err]).toEqual(['RF64 / BW64', '']);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['RF64 header', 'ds64 chunk', 'bext chunk', 'fmt chunk', 'data chunk']);
    expect(field(m, 'RF64 size')?.val).toBe('0xFFFFFFFF · in ds64');
    // file size − 8, the 400 16-bit samples ffprobe counts, and the texts ffprobe prints
    expect(field(m, 'RF64 size (64-bit)')).toMatchObject({ o: 20, n: 8, val: '1526 byte' });
    expect(field(m, 'data size (64-bit)')).toMatchObject({ o: 28, n: 8, val: '800 byte' });
    expect(field(m, 'Sample count (64-bit)')).toMatchObject({ o: 36, n: 8, val: '400' });
    expect(field(m, 'Sample data')).toMatchObject({ o: 734, n: 800, val: '800 byte · 400 frames · 0.050 s' });
    expect(field(m, 'Description')).toMatchObject({ n: 256, val: '50 ms of a 440 Hz tone' });
    expect(field(m, 'Originator')?.val).toBe('File Anatomy');
    expect(field(m, 'Time reference')?.val).toBe('288000000');
    expect(field(m, 'UMID')).toMatchObject({ n: 64, val: 'none (all zero)' });
    expect(field(m, 'Reserved')?.n).toBe(190);
    expect(field(m, 'Coding history')?.val).toContain('A=PCM,F=8000,W=16,M=mono');
    expect(diagnose(m, b, translator('en'))).toMatchObject({ status: 'healthy', findings: [] });
  });

  test('BW64: chna entries, unused ones, axml as text, the dummy field', async () => {
    const b = await load('rf64/presets/bw64-adm.wav');
    const m = parse(b, 'en');
    expect(field(m, 'Signature')?.val).toBe('BW64');
    expect(field(m, 'Dummy')).toMatchObject({ o: 36, n: 8, val: '0' });
    expect(field(m, 'Track UIDs')?.val).toBe('2');
    const all = (name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);
    expect(all('Track index')).toEqual(['1', '2']);
    expect(all('Track UID')).toEqual(['ATU_00000001', 'ATU_00000002']);
    expect(all('Track format')).toEqual(['AT_00010001_01', 'AT_00010002_01']);
    expect(all('Pack format')).toEqual(['AP_00010002', 'AP_00010002']);
    // two spare entries of 40 bytes
    expect(field(m, 'Unused entries')?.n).toBe(80);
    expect(field(m, 'XML text')).toMatchObject({ k: 'str', n: 447 });
  });

  test('the ds64 table gives the size of a chunk other than data', async () => {
    const b = await load('rf64/presets/size-table.wav');
    const m = parse(b, 'en');
    expect(field(m, 'Table: chunk ID')?.val).toBe('axml');
    expect(field(m, 'XML text')?.n).toBe(447);
    expect(m.fields.filter((f) => f.name === 'Chunk size').at(-1)!.val).toBe('0xFFFFFFFF · 447 byte (ds64)');
    // without the entry nothing gives the size
    const c = b.slice();
    c[44] = 0;
    expect(check(c).status).toBe('broken');
  });

  test('a 32-bit size that is not FFFFFFFF wins over ds64', () => {
    const body = [FMT, chunk('data', [1, 2, 3, 4])];
    const b = file('RF64', [ds64(999, 999, 999), ...body], 4 + 36 + 24 + 12);
    expect(field(run(wav, b), 'Sample data')?.val).toStartWith('4 byte · 4 frames');
    expect(check(b).findings).toEqual([]);
  });

  test('fact: FFFFFFFF points to the sample count in ds64', async () => {
    const m = parse(await load('rf64/presets/mu-law.wav'), 'en');
    expect(field(m, 'Sample length')?.val).toBe('0xFFFFFFFF · 400 (ds64)');
  });

  test('sizes over 4 GiB in a header read: the numbers ffprobe and afinfo give for the whole file', () => {
    // the header afconvert writes for 4,300,000,000 bytes of 16-bit stereo: RF64 size 0x1004CDAF8, data 0x1004CCB00
    const fmt = chunk('fmt ', [...le(1, 2), ...le(2, 2), ...le(48000, 4), ...le(192000, 4), ...le(4, 2), ...le(16, 2)]);
    const b = file('RF64', [ds64(0x1004cdaf8, 0x1004ccb00, 1075000000), fmt, chunk('FLLR', new Array(4008).fill(0)), chunk('data', new Array(64).fill(0), FF)]);
    const m = parse(b, 'en');
    expect(field(m, 'RF64 size (64-bit)')?.val).toStartWith('4300004088 byte');
    expect(field(m, 'data size (64-bit)')?.val).toBe('4300000000 byte');
    expect(field(m, 'Sample data')).toMatchObject({ o: 4096, n: 64, cut: 4300000000 });
    expect(diagnose(m, b, translator('en')).findings.every((f) => f.why === 'cut')).toBe(true);
  });

  test('fact: FFFFFFFF with 0 in ds64 is an unknown count, not 0 samples', () => {
    // BS.2088 makes the third value of ds64 a dummy, written as 0
    const b = file('BW64', [ds64(4 + 36 + 24 + 12 + 12, 4, 0), FMT, chunk('fact', le(FF, 4)), chunk('data', [1, 2, 3, 4], FF)]);
    const m = parse(b, 'en');
    expect(field(m, 'Sample length')?.val).toBe('0xFFFFFFFF · not known');
    expect(m.tour!.some((s) => s.say.includes('0 samples per channel'))).toBe(false);
    expect(check(b).findings).toEqual([]);
  });

  test('a size just below 2^64 is past the end, not a stream', () => {
    const b = file('RF64', [chunk('ds64', [0xfe, ...new Array(7).fill(255), 0xfe, ...new Array(7).fill(255), ...new Array(12).fill(0)]), FMT, chunk('data', [1, 2, 3, 4], FF)]);
    expect(field(run(wav, b), 'RF64 size (64-bit)')?.val).toStartWith('18446744073709551614 byte');
    expect(check(b).status).toBe('broken');
  });

  test('ds64 that a stream writer left empty: the audio runs to the end', () => {
    const b = file('RF64', [ds64(0, 0, 0), FMT, chunk('data', [1, 2, 3, 4], FF)]);
    expect(field(run(wav, b), 'Sample data')?.n).toBe(4);
    expect(check(b).status).toBe('suspicious');
  });

  test('no ds64, a short one, and a table longer than its chunk are faults', () => {
    const data = chunk('data', [1, 2, 3, 4]);
    const none = file('RF64', [FMT, data]);
    expect(field(run(wav, none), 'RF64 size')?.val).toBe('0xFFFFFFFF · no ds64 chunk follows');
    expect(check(none).status).toBe('broken');
    expect(ids(none)).toEqual(['fmt ', 'data']);
    expect(check(file('BW64', [chunk('ds64', new Array(16).fill(0)), FMT, data])).status).toBe('broken');
    const long = file('RF64', [ds64(76, 4, 4, [], 9), FMT, data]);
    expect(field(run(wav, long), 'Table length')?.val).toBe('9 · room for 0');
    expect(check(long).status).toBe('suspicious');
  });

  test('appended bytes are trailing data; a chna count past its chunk is flagged', () => {
    const body = [FMT, chunk('data', [1, 2, 3, 4], FF)];
    const whole = file('BW64', [ds64(76, 4, 0), ...body]);
    expect(check(whole)).toMatchObject({ status: 'healthy', findings: [] });
    const b = new Uint8Array([...whole, ...chars('GARBAGE~GARBAGE~')]);
    expect(field(run(wav, b), 'Trailing data')).toMatchObject({ o: 84, n: 16, tail: true });
    const c = file('BW64', [ds64(76 + 12, 4, 0), chunk('chna', [1, 0, 1, 0]), ...body]);
    expect(field(run(wav, c), 'Track UIDs')).toMatchObject({ val: '1 · room for 0', bad: 'value' });
  });

  test('matcher: RF64 or BW64 with the WAVE form, nothing else', () => {
    const { match } = FORMATS.find((f) => f.key === 'rf64')!;
    const on = (s: string) => match(new Uint8Array(chars(s)));
    expect([on('RF64\xff\xff\xff\xffWAVE'), on('BW64\0\0\0\0WAVE')]).toEqual([true, true]);
    expect([on('RIFF\0\0\0\0WAVE'), on('RF64\xff\xff\xff\xffAVI '), on('RF64'), on('riff\x2e\x91\xcf\x11')]).toEqual([false, false, false, false]);
  });

  test('an RF64 file inside another file is found', async () => {
    const a = await load('bmp/sample.bmp');
    const m = parse(new Uint8Array([...a, ...(await load('rf64/sample.wav'))]), 'en');
    expect(m.traits?.map((x) => [x.kind, x.name])).toContainEqual(['embedded', 'RF64 / BW64']);
  });

  test('Turkish: same fields, Turkish names', async () => {
    for (const p of ['sample.wav', 'presets/bw64-adm.wav', 'presets/size-table.wav']) {
      const b = await load('rf64/' + p);
      const [en, tr] = [run(wav, b, 'en'), run(wav, b, 'tr')];
      expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
      expect(field(tr, 'data boyutu (64 bit)')).toBeDefined();
    }
  });

  test('every truncation is told as a cut; mutations stay covered', async () => {
    for (const p of ['sample.wav', 'presets/bw64-adm.wav', 'presets/size-table.wav']) {
      const b = await load('rf64/' + p);
      for (let n = 0; n < b.length; n++) {
        const c = b.subarray(0, n);
        const m = run(wav, c);
        expectCoverage(m, n);
        if (n >= 12 && diagnose(m, c, translator('en')).status !== 'broken') throw new Error(`${p} cut at ${n} is not broken`);
      }
      for (const c of mutations(b, 300)) expectCoverage(parse(c, 'en'), c.length);
    }
  });

  test('hostile tables and chains stay fast', () => {
    const big = (head: number[], unit: number[]) => {
      const b = new Uint8Array((1 << 20) - 1);
      b.set(head);
      for (let p = head.length; p + unit.length <= b.length; p += unit.length) b.set(unit, p);
      return b;
    };
    const start = [...file('RF64', [ds64(0, 0, 0)])];
    for (const b of [
      big([...chars('RF64'), ...le(FF, 4), ...chars('WAVEds64'), ...le(1e6, 4), ...le(9, 8), ...le(9, 8), ...le(9, 8), ...le(FF, 4)], chars('axmlaxmlaxml')),
      big(start, chunk('chna', [1, 0, 1, 0, ...new Array(40).fill(0)])),
      big(start, chunk('data', [], FF)),
    ]) {
      const t0 = performance.now();
      expectCoverage(run(wav, b), b.length);
      expect(performance.now() - t0).toBeLessThan(1000);
    }
  });
});
