import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { aiff, ext80 } from '../../src/formats/aiff';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const u16 = (...x: number[]) => x.flatMap((v) => [(v >> 8) & 255, v & 255]);
const u32 = (x: number) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
/** 8000 Hz as SANE writes it: 1.953125 × 2^12. */
const HZ8000 = [0x40, 0x0b, 0xfa, 0, 0, 0, 0, 0, 0, 0];
const chunk = (id: string, data: number[], size = data.length) => [...chars(id), ...u32(size), ...data, ...(data.length & 1 ? [0] : [])];
const form = (type: string, chunks: number[][], size?: number) => {
  const body = chunks.flat();
  return new Uint8Array([...chars('FORM'), ...u32(size ?? body.length + 4), ...chars(type), ...body]);
};
const comm = (ch: number, frames: number, bits: number, type?: string, rate = HZ8000) => chunk('COMM', [...u16(ch), ...u32(frames), ...u16(bits), ...rate, ...(type ? [...chars(type), 0, 0] : [])]);
const ssnd = (n: number, off = 0, block = 0) => chunk('SSND', [...u32(off), ...u32(block), ...new Array(n).fill(1)]);
const FVER = chunk('FVER', [0xa2, 0x80, 0x51, 0x40]);
const aifc = (type: string, ch: number, frames: number, bits: number, n: number) => form('AIFC', [FVER, comm(ch, frames, bits, type), ssnd(n)]);
const status = (b: Uint8Array) => diagnose(run(aiff, b), b, translator('en')).status;
const val = (b: Uint8Array, name: string) => field(run(aiff, b), name)?.val;

describe('AIFF', () => {
  test('sample: every chunk and value', async () => {
    const b = await load('sample.aiff');
    const m = run(aiff, b);
    expect(parse(b).fmt).toBe('AIFF');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['FORM header', 'COMM chunk', 'NAME chunk', 'MARK chunk', 'INST chunk', 'COMT chunk', 'SSND chunk']);
    const want = {
      'FORM size': '980 byte', Channels: '1', 'Sample frames': '400', 'Sample size': '16 bit', 'Sample rate': '8000 Hz', Name: 'File Anatomy tone', 'Marker count': '2',
      'Marker name': 'loop start', 'Base note': '69', 'Sustain loop': '1 · forward', 'Loop begin': '1 · frame 0', 'Loop end': '2 · frame 400', 'Release loop': '0 · no loop',
      Time: '2026-01-01 00:00:00', Comment: 'A4, 440 Hz, 50 ms.', 'Sound data': '800 byte · 400 frames · 0.050 s',
    };
    for (const [name, v] of Object.entries(want)) expect([name, field(m, name)?.val]).toEqual([name, v]);
    expect(status(b)).toBe('healthy');
  });

  test('80-bit extended numbers', () => {
    const x = (s: string) => ext80(Uint8Array.fromHex(s), 0);
    // 44100 and 48000 as in the wild; the two old Mac rates are 16.16 numbers, 0x56EE8BA3 and 0x2B7745D1
    expect(x('400eac44000000000000')).toBe(44100);
    expect(x('400ebb80000000000000')).toBe(48000);
    expect(x('400daddd174600000000')).toBe(0x56ee8ba3 / 65536);
    expect(x('3fff8000000000000000')).toBe(1);
    expect(x('bffe8000000000000000')).toBe(-0.5);
    expect(x('00000000000000000000')).toBe(0);
    // infinity, and a finite number too large for a double
    expect(x('7fff8000000000000000')).toBeNaN();
    expect(x('7ffeffffffffffffffff')).toBeNaN();
  });

  test('a rate that is no positive number is flagged', () => {
    for (const rate of [[0x7f, 0xff, 0x80, 0, 0, 0, 0, 0, 0, 0], new Array(10).fill(0), [0xc0, 0x0b, 0xfa, 0, 0, 0, 0, 0, 0, 0], [0x7f, 0xfe, ...new Array(8).fill(255)]]) {
      const b = form('AIFF', [comm(1, 4, 8, undefined, rate), ssnd(4)]);
      expect(field(run(aiff, b), 'Sample rate')?.bad).toBe('value');
    }
  });

  test('a second COMM or SSND, and an AIFC without a compression type, are flagged', () => {
    // AIFF 1.3 and the AIFF-C draft: one and only one COMM, a maximum of one SSND
    const one = comm(1, 4, 16);
    for (const b of [form('AIFF', [one, comm(2, 2, 16), ssnd(8)]), form('AIFF', [one, ssnd(8), ssnd(8)]), form('AIFC', [FVER, one, ssnd(8)])]) expect(status(b)).toBe('suspicious');
    expect(val(form('AIFF', [one, comm(2, 2, 16), ssnd(8)]), 'Channels')).toBe('1');
  });

  test('presets: codec, frames and rate as afinfo and ffprobe report them', async () => {
    const of = async (f: string) => {
      const b = await load('aiff/presets/' + f);
      const m = run(aiff, b);
      expectCoverage(m, b.length);
      expect(status(b)).toBe('healthy');
      const s = field(m, 'Sound data')!;
      return [field(m, 'Channels')?.val, field(m, 'Sample frames')?.val, field(m, 'Sample rate')?.val, field(m, 'Compression type')?.val, s.o, s.n];
    };
    expect(await of('sowt-stereo.aifc')).toEqual(['2', '220', '44100 Hz', 'sowt · PCM, little-endian', 84, 880]);
    expect(await of('float32.aifc')).toEqual(['1', '160', '≈ 22254.545455 Hz', 'fl32 · 32-bit float, big-endian', 84, 640]);
    expect(await of('pcm24-aligned.aiff')).toEqual(['1', '161', '48000 Hz', undefined, 512, 483]);
    expect(await of('ima4.aifc')).toEqual(['1', '10', '8000 Hz', 'ima4 · IMA ADPCM 4:1', 72, 340]);
  });

  test('frame count against the sound data, by codec', () => {
    // bytes per frame and channel; a packet codec counts packets
    const sizes: [string, number, number][] = [['NONE', 12, 2], ['NONE', 24, 3], ['twos', 16, 2], ['sowt', 16, 2], ['raw ', 8, 1], ['in24', 24, 3], ['in32', 32, 4], ['42ni', 24, 3], ['23ni', 32, 4], ['fl32', 32, 4], ['FL32', 32, 4], ['fl64', 64, 8], ['ulaw', 16, 1], ['ALAW', 16, 1], ['ima4', 16, 34], ['MAC3', 8, 2], ['MAC6', 8, 1], ['ACE2', 8, 1], ['ACE8', 8, 3]];
    for (const [type, bits, w] of sizes) {
      expect([type, status(aifc(type, 2, 10, bits, 20 * w))]).toEqual([type, 'healthy']);
      const b = aifc(type, 2, 10, bits, 20 * w - 1);
      expect([type, status(b)]).toEqual([type, 'suspicious']);
      expect(val(b, 'Sample frames')).toBe(`10 · ${20 * w} byte, SSND holds ${20 * w - 1}`);
    }
    // this site cannot work out the size of these, so it says nothing about the count
    expect(status(aifc('GSM ', 1, 10, 16, 7))).toBe('healthy');
    expect(val(aifc('zzzz', 1, 10, 16, 7), 'Compression type')).toBe('zzzz · not known to this site');
  });

  test('bytes after the last frame are allowed and named', () => {
    const b = form('AIFF', [comm(1, 4, 16), ssnd(20, 6, 8)]);
    const m = run(aiff, b);
    expect(m.fields.filter((f) => f.name === 'Unused bytes').map((f) => f.n)).toEqual([6, 6]);
    expect(field(m, 'Sound data')).toMatchObject({ o: 60, n: 8 });
    expect(status(b)).toBe('healthy');
    expect(field(run(aiff, form('AIFF', [comm(1, 0, 16), ssnd(4, 99)])), 'Offset')?.bad).toBe('value');
  });

  test('chunks come in any order', () => {
    const b = form('AIFF', [ssnd(8), comm(1, 4, 16)]);
    expect(val(b, 'Sound data')).toBe('8 byte · 4 frames · 0.001 s');
    expect(status(b)).toBe('healthy');
  });

  test('odd chunks: with the pad byte, without it, and with a FORM size that leaves the last one out', () => {
    const name = chunk('NAME', chars('abc'));
    const ids = (b: Uint8Array) => run(aiff, b).fields.filter((f) => f.name === 'Chunk ID').map((f) => f.val);
    let b = form('AIFF', [comm(1, 4, 8), name, ssnd(4)]);
    expect(ids(b)).toEqual(['COMM', 'NAME', 'SSND']);
    expect(status(b)).toBe('healthy');
    b = form('AIFF', [comm(1, 4, 8), name.slice(0, -1), ssnd(4)]);
    expect(ids(b)).toEqual(['COMM', 'NAME', 'SSND']);
    // afinfo and ffprobe lose their way in such a file
    expect(status(b)).toBe('suspicious');
    const whole = form('AIFF', [comm(1, 5, 8), ssnd(5)]);
    b = form('AIFF', [comm(1, 5, 8), ssnd(5)], whole.length - 9);
    expect(field(run(aiff, b), 'Pad byte')?.o).toBe(b.length - 1);
    expect(status(b)).toBe('healthy');
    // the pad byte itself is missing at the end
    expect(diagnose(run(aiff, whole.slice(0, -1)), whole.slice(0, -1), translator('en')).findings.map((f) => f.why)).toContain('cut');
  });

  test('cut, wrong and appended sizes', () => {
    const whole = form('AIFF', [comm(1, 4, 16), ssnd(8)]);
    expect(status(whole.slice(0, -3))).toBe('broken');
    expect(status(form('AIFF', [comm(1, 4, 16), ssnd(8)], 999))).toBe('suspicious');
    expect(status(form('AIFF', [comm(1, 4, 16), ssnd(8)], 40))).toBe('suspicious');
    const b = new Uint8Array([...whole, ...chars('GARBAGE~GARBAGE~')]);
    const m = parse(b);
    expect(field(m, 'Trailing data')).toMatchObject({ o: whole.length, n: 16, tail: true });
    expect(m.traits?.some((x) => x.kind === 'overlay')).toBe(true);
    // no COMM, or frames without SSND
    expect(status(form('AIFF', [ssnd(8)]))).toBe('broken');
    expect(status(form('AIFF', [comm(1, 4, 16)]))).toBe('broken');
    expect(status(form('AIFF', [comm(1, 0, 16)]))).toBe('healthy');
  });

  test('a stream whose sizes were never filled in still shows its sound', () => {
    const b = form('AIFF', [comm(1, 0, 16), [...chars('SSND'), ...u32(0), ...new Array(8).fill(0), 1, 2, 3, 4, 5, 6]], 0);
    const m = run(aiff, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Sound data')).toMatchObject({ n: 6, val: '6 byte · 3 frames · 0.000 s' });
    expect(status(b)).toBe('suspicious');
  });

  test('loops, markers and versions that do not add up', () => {
    const inst = (mode: number, from: number, to: number) => chunk('INST', [60, 0xfd, 57, 63, 1, 127, ...u16(6, mode, from, to, 0, 0, 0)]);
    const mark = chunk('MARK', [...u16(1, 7), ...u32(2), 1, 65]);
    const f = (...c: number[][]) => form('AIFF', [comm(1, 4, 8), ...c, ssnd(4)]);
    expect(val(f(mark, inst(1, 7, 7)), 'Detune')).toBe('-3 cent');
    expect(val(f(mark, inst(1, 7, 7)), 'Gain')).toBe('6 dB');
    expect(status(f(inst(1, 7, 7), mark))).toBe('healthy');
    expect(status(f(mark, inst(2, 7, 8)))).toBe('suspicious');
    expect(status(f(mark, inst(0, 7, 8)))).toBe('healthy');
    expect(status(f(mark, inst(3, 7, 7)))).toBe('suspicious');
    expect(val(f(chunk('MARK', [...u16(5, 7), ...u32(2), 1, 65])), 'Marker count')).toBe('5 · 1 fit');
    expect(status(form('AIFC', [chunk('FVER', [0, 0, 0, 1]), comm(1, 4, 8, 'NONE'), ssnd(4)]))).toBe('suspicious');
  });

  test('the rarer chunks', () => {
    const b = form('AIFF', [
      comm(1, 4, 8), chunk('AUTH', chars('A')), chunk('(c) ', chars('1988 X')), chunk('ANNO', [0x8e]), chunk('APPL', [...chars('stoc'), 3, ...chars('abc'), 9]), chunk('MIDI', [0xf0, 0xf7]),
      chunk('AESD', new Array(24).fill(0)), chunk('SAXL', [...u16(1, 7, 3), 1, 2, 3, 0]), chunk('CHAN', [...u32(0x650002), ...u32(0), ...u32(0)]),
      chunk('PEAK', [...u32(1), ...u32(86400), 0x3f, 0, 0, 0, ...u32(2)]), chunk('ID3 ', [...chars('ID3'), 3, 0, 0, 0, 0, 0, 2, 0, 0]), ssnd(4),
    ]);
    const m = run(aiff, b);
    expectCoverage(m, b.length);
    expect(status(b)).toBe('healthy');
    const got = ['Author', 'Copyright', 'Annotation', 'Application signature', 'Application name', 'Application data', 'Accelerator data', 'Layout tag', 'Time', 'Peak', 'ID3v2 header'].map((x) => field(m, x)?.val);
    // 0x8E is é in Mac Roman
    expect(got).toEqual(['A', '1988 X', 'é', 'stoc', 'abc', '1 byte', '3 byte', '0x650002 · stereo', '1970-01-02 00:00:00', '0.5', 'ID3v2.3.0']);
  });

  test('an AIFF inside another file is found; the word FORM is not', async () => {
    const inner = await load('sample.aiff');
    const host = new Uint8Array([...(await load('sample.png')), ...chars('PLATFORM FORMAT '), ...inner]);
    const found = parse(host).traits?.filter((x) => x.kind === 'embedded') ?? [];
    expect(found.map((x) => [x.name, x.n])).toEqual([['AIFF', inner.length]]);
  });

  test('other IFF files are not AIFF', () => {
    expect(parse(form('ILBM', [])).fmt).not.toBe('AIFF');
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('sample.aiff');
    const en = run(aiff, b, 'en');
    const tr = run(aiff, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('FORM başlığı');
    expect(field(tr, 'Örnekleme hızı')?.val).toBe('8000 Hz');
  });

  test('every truncation and 300 mutations of each file stay covered', async () => {
    for (const f of ['sample.aiff', 'presets/ima4.aifc', 'presets/pcm24-aligned.aiff']) {
      const b = await load('aiff/' + f);
      // the sound is one field, so steps of 5 inside it are enough
      for (let n = 4; n < b.length; n += n < 200 || n > b.length - 6 ? 1 : 5) {
        const c = b.subarray(0, n);
        const m = run(aiff, c);
        expectCoverage(m, n);
        // only a missing last pad byte leaves the sound whole
        expect(diagnose(m, c, translator('en')).status).toBe(f.includes('pcm24') && n === b.length - 1 ? 'suspicious' : 'broken');
      }
      for (const c of mutations(b, 300)) {
        const en = parse(c, 'en');
        const tr = parse(c, 'tr');
        expectCoverage(en, c.length);
        expect(tr.fields.length).toBe(en.fields.length);
        expect(tr.tour?.length).toBe(en.tour?.length);
      }
    }
  });

  test('hostile counts in a large file stay fast', () => {
    const b = new Uint8Array(1_000_000);
    const put = (id: string, o: number, n: number, d: number[]) => b.set([...chars(id), ...u32(n), ...d], o);
    b.set([...chars('FORM'), ...u32(b.length - 8), ...chars('AIFF')]);
    put('MARK', 12, 500_000, u16(0xffff));
    for (let p = 500_020; p + 28 <= b.length; p += 28) put('INST', p, 20, [0, 0, 0, 0, 0, 0, 0, 0, ...u16(1, 9, 9, 1, 9, 9)]);
    const s = performance.now();
    expect(parse(b).fmt).toBe('AIFF');
    expect(performance.now() - s).toBeLessThan(1000);
  });
});
