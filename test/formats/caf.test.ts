import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { caf } from '../../src/formats/caf';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const PRESETS = ['sample.caf', 'presets/aac.caf', 'presets/ima4.caf', 'presets/stream.caf', 'presets/surround.caf', 'presets/sampler.caf'];
const status = (b: Uint8Array) => diagnose(run(caf, b), b, translator('en')).status;
const groups = (b: Uint8Array) => run(caf, b).groups.map((g) => g.name);

const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const be = (x: number | bigint, n: number) => Array.from({ length: n }, (_, i) => Number((BigInt.asUintN(64, BigInt(x)) >> BigInt(8 * (n - 1 - i))) & 255n));
const f64 = (x: number) => { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, x); return [...new Uint8Array(v.buffer)]; };
const chunk = (id: string, data: number[], size: number | bigint = data.length) => [...chars(id), ...be(size, 8), ...data];
const desc = (id = 'lpcm', bpp = 2, fpp = 1, bits = 16, ch = 1, flags = 0, rate = 8000) => chunk('desc', [...f64(rate), ...chars(id), ...[flags, bpp, fpp, ch, bits].flatMap((x) => be(x, 4))]);
const data = (n: number, size = n + 4) => chunk('data', [0, 0, 0, 0, ...new Array(n).fill(7)], size);
const pakt = (packets: number, valid: number, table: number[], rest = 0) => chunk('pakt', [...be(packets, 8), ...be(valid, 8), ...be(0, 4), ...be(rest, 4), ...table]);
const file = (...c: number[][]) => new Uint8Array([...chars('caff'), 0, 1, 0, 0, ...c.flat()]);

describe('CAF', () => {
  // the values expected here are what Apple's afinfo prints for the same files
  test('sample: desc, chan, info, data', async () => {
    const b = await load('sample.caf');
    const m = parse(b, 'en');
    expect(m).toMatchObject({ fmt: 'CAF', err: '' });
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['CAF header', 'desc chunk', 'chan chunk', 'info chunk', 'data chunk']);
    expect(field(m, 'Sample rate')?.val).toBe('8000 Hz');
    expect(field(m, 'Format ID')?.val).toBe('lpcm · Linear PCM');
    expect(field(m, 'Format flags')?.val).toBe('0x0 · signed integer, big-endian');
    expect(field(m, 'Layout tag')?.val).toBe('0x640001 · Mono, 1 channel');
    expect(field(m, 'Title')?.val).toBe('File Anatomy tone');
    expect(field(m, 'Audio data')).toMatchObject({ o: 153, val: '800 byte · 400 frames · 0.050 s' });
  });

  test('every preset is healthy, fully mapped and the same in Turkish', async () => {
    for (const p of PRESETS) {
      const b = await load('caf/' + p);
      const m = run(caf, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap' || f.bad), p).toBe(false);
      expect(status(b), p).toBe('healthy');
      const tr = run(caf, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
    }
    expect(field(run(caf, await load('sample.caf'), 'tr'), 'Örnekleme hızı')?.val).toBe('8000 Hz');
  });

  test('AAC: packet table, cookie and trimmed frames', async () => {
    const m = run(caf, await load('caf/presets/aac.caf'));
    expect(field(m, 'Bytes per packet')?.val).toBe('0 · varies');
    expect(field(m, 'Number of packets')?.val).toBe('6 · 777 of 777 bytes of audio');
    expect(field(m, 'Valid frames')?.val).toBe('3200 · 0.200 s');
    expect([field(m, 'Priming frames')?.val, field(m, 'Remainder frames')?.val]).toEqual(['2112', '832']);
    // 81 2B: (0x81 & 7F) × 128 + 2B = 171
    expect(field(m, 'Packet 2')).toMatchObject({ n: 2, val: '171 byte' });
    expect(field(m, 'AudioSpecificConfig')?.val).toBe('AAC LC · 16000 Hz · channel configuration 1');
  });

  test('sampler: markers, region, instrument, peak, overview, UMID, uuid', async () => {
    const m = run(caf, await load('caf/presets/sampler.caf'));
    expect(field(m, 'Marker ID')?.val).toBe('1 · attack');
    expect(field(m, 'Frame position')?.val).toBe('18');
    expect(m.fields.filter((f) => / type$/.test(f.name) && f.name.startsWith('Marker')).map((f) => f.val)).toEqual(['0 · generic', 'slbg · sustain loop start', 'slen · sustain loop end']);
    expect(field(m, 'Region flags')?.bits?.map((x) => x.name)).toEqual(['Loop', 'Play forward', 'Play backward']);
    expect(field(m, 'Base note')?.val).toBe('69');
    expect(field(m, 'Instrument name')?.val).toBe('2 · File Anatomy tone');
    expect(field(m, 'Peak of channel 1')?.val).toBe('-0.5');
    expect(field(m, 'MIDI file')?.val).toBe('33 byte · MThd · tracks: 1');
    expect(field(m, 'Comment')?.val).toBe('faded in');
    expect(field(m, 'UUID')?.val).toBe('f11ea7a7-0000-4000-8000-000000000001');
  });

  test('the variable-length integers of table 2-9 of the specification', () => {
    const table = [[1], [0x11], [0x7f], [0x81, 0], [0x81, 2], [0x82, 1], [0xff, 0x7f], [0x81, 0x80, 0]];
    const want = [1, 17, 127, 128, 130, 257, 16383, 16384];
    const b = file(desc('opus', 0, 960, 0), pakt(8, 8 * 960, table.flat()), data(want.reduce((a, x) => a + x, 0)));
    const m = run(caf, b);
    expect(want.map((_, i) => field(m, `Packet ${i + 1}`)?.val)).toEqual(want.map((x) => `${x} byte`));
    expect(status(b)).toBe('healthy');
  });

  test('entries hold frames, or bytes and frames, by what desc leaves at 0', () => {
    let b = file(desc('zzzz', 10, 0, 0), pakt(2, 300, [100, 0x81, 0x48]), data(20));
    expect(field(run(caf, b), 'Packet 2')?.val).toBe('200 frames');
    expect(status(b)).toBe('healthy');
    b = file(desc('flac', 0, 0, 0), pakt(2, 30, [5, 10, 6, 20]), data(11));
    expect(field(run(caf, b), 'Packet 2')?.val).toBe('6 byte · 20 frames');
    expect(status(b)).toBe('healthy');
  });

  test('the packet table is checked against the audio and the frame counts', () => {
    const opus = desc('opus', 0, 960, 0);
    expect(status(file(opus, data(100), pakt(2, 1900, [50, 50], 20)))).toBe('healthy');
    // room for more entries is allowed
    expect(status(file(opus, pakt(2, 1920, [50, 50, 0, 0, 0]), data(100)))).toBe('healthy');
    expect(status(file(opus, pakt(2, 1920, [50, 40]), data(100)))).toBe('suspicious');
    expect(status(file(opus, pakt(2, 1920, [50, 90]), data(100)))).toBe('broken');
    expect(status(file(opus, pakt(3, 2880, [50, 50]), data(100)))).toBe('broken');
    expect(status(file(opus, pakt(2, 5, [50, 50]), data(100)))).toBe('suspicious');
    expect(status(file(opus, data(100)))).toBe('broken');
  });

  test('packets of one size need a packet count of 0', () => {
    const ima = desc('ima4', 34, 64, 0);
    expect(status(file(ima, pakt(0, 300, [], 20), data(170)))).toBe('healthy');
    // afinfo refuses this one
    expect(status(file(ima, pakt(5, 300, [], 20), data(170)))).toBe('suspicious');
  });

  test('table entries too long for any file and 64-bit extremes', () => {
    const b = file(desc('opus', 0, 960, 0), pakt(2, 1920, [50, ...new Array(200).fill(255), 1]), data(100));
    expect(field(run(caf, b), 'Number of packets')?.val).toBe('2 · the table holds 1');
    expect(status(b)).toBe('broken');
    // leading groups of zero bits are only a longer way to write the number
    expect(status(file(desc('opus', 0, 960, 0), pakt(1, 960, [...new Array(20).fill(0x80), 50]), data(50)))).toBe('healthy');
    const size = (n: bigint) => run(caf, file(desc(), chunk('data', [0, 0, 0, 0, 1, 1], n))).fields.filter((f) => f.name === 'Chunk size').at(-1)?.val;
    expect(size((1n << 63n) - 1n)).toBe('9223372036854775807 byte · past end of file');
    expect(size(-(1n << 63n))).toBe('-9223372036854775808 byte · negative');
  });

  test('a sample rate that is no positive finite number is flagged and gives no duration', () => {
    for (const rate of [0, -8000, Infinity, NaN]) {
      const b = file(desc('lpcm', 2, 1, 16, 1, 0, rate), data(100));
      expect(status(b)).toBe('suspicious');
      expect(field(run(caf, b), 'Audio data')?.val).toBe('100 byte · 50 frames');
      expect(parse(b, 'en').tour!.some((x) => x.say.includes('Duration'))).toBe(false);
    }
  });

  test('a data size of −1 runs to the end; any other size past the end is a cut', () => {
    const b = file(desc(), data(100, -1));
    expect(field(run(caf, b), 'Audio data')?.val).toBe('100 byte · 50 frames · 0.006 s');
    expect(status(b)).toBe('healthy');
    expect(status(file(desc(), data(100, 200)))).toBe('broken');
    expect(status(file(desc(), chunk('free', [0, 0], -5), data(10)))).toBe('broken');
  });

  test('desc and data are required, desc first and data once', () => {
    expect(status(file(desc()))).toBe('broken');
    expect(status(file(data(10)))).toBe('broken');
    expect(status(file(chunk('free', [0]), desc(), data(10)))).toBe('suspicious');
    expect(status(file(desc(), data(10), data(10)))).toBe('suspicious');
  });

  test('desc values a player cannot use; samples in wider slots are fine', () => {
    expect(status(file(desc('lpcm', 4, 1, 24), data(100)))).toBe('healthy');
    for (const d of [desc('lpcm', 2, 1, 0), desc('lpcm', 2, 1, 16, 0), desc('lpcm', 2, 0), desc('lpcm', 2, 4), desc('lpcm', 2, 1, 24)]) expect(status(file(d, data(100)))).toBe('broken');
    const b = file(desc(), data(10));
    b[5] = 2;
    expect(status(b)).toBe('broken');
  });

  test('chan: a layout for another number of channels is flagged', () => {
    const chan = (tag: number, map: number, ...labels: number[]) => chunk('chan', [...[tag, map, labels.length].flatMap((x) => be(x, 4)), ...labels.flatMap((x) => [...be(x, 4), ...new Array(16).fill(0)])]);
    const stereo = desc('lpcm', 4, 1, 16, 2);
    expect(status(file(stereo, chan(0x650002, 0), data(8)))).toBe('healthy');
    expect(status(file(stereo, chan(0x10000, 3), data(8)))).toBe('healthy');
    const b = file(stereo, chan(0, 0, 1, 2), data(8));
    expect(status(b)).toBe('healthy');
    expect(field(run(caf, b), 'Channel 2 label')?.val).toBe('2 · Right');
    expect(status(file(desc(), chan(0x650002, 0), data(8)))).toBe('suspicious');
  });

  test('a zero byte after an odd chunk does not shift the chunks after it', () => {
    const odd = chunk('info', [0, 0, 0, 1, ...chars('year\x002026\0')]);
    expect(odd.length & 1).toBe(0);
    const one = chunk('free', [1, 2, 3]);
    for (const b of [file(desc(), one, data(4)), file(desc(), one, [0], data(4)), file(desc(), odd, data(3), [0])]) {
      expectCoverage(run(caf, b), b.length);
      expect(status(b)).toBe('healthy');
      expect(groups(b).at(-1)).toBe('data chunk');
    }
    expect(field(run(caf, file(desc(), one, [0], data(4))), 'Zero byte after an odd chunk')?.n).toBe(1);
  });

  test('bytes that start no chunk after the audio are trailing data; unknown chunks are kept', () => {
    const b = new Uint8Array([...file(desc(), data(8)), ...chars('GARBAGE~GARBAGE~')]);
    expect(field(run(caf, b), 'Trailing data')).toMatchObject({ n: 16, tail: true });
    expect(groups(file(desc(), data(8), chunk('Zz01', [1, 2])))).toContain('Zz01 chunk');
  });

  test('ALAC cookie: the 24-byte setup, plain and inside the older atoms', () => {
    const setup = [...be(4096, 4), 0, 16, 40, 10, 14, 1, ...be(255, 2), ...be(0, 4), ...be(0, 4), ...be(8000, 4)];
    const wrap = [...be(12, 4), ...chars('frmaalac'), ...be(36, 4), ...chars('alac'), ...be(0, 4), ...setup];
    for (const k of [setup, wrap]) {
      const m = run(caf, file(desc('alac', 0, 4096, 0, 1, 1), chunk('kuki', k), pakt(1, 4096, [9]), data(9)));
      expect(field(m, 'Bit depth')?.val).toBe('16 bit');
      expect(field(m, 'Format flags')?.val).toBe('1 · 16-bit source');
      expect(m.fields.some((f) => f.name === 'Chunk data')).toBe(false);
    }
  });

  test('a float that is not a number is said in words, in fields, steps and findings', () => {
    const nan4 = [0x7f, 0xc0, 0, 0];
    const chan = chunk('chan', [...be(0, 4), ...be(0, 4), ...be(1, 4), ...be(1, 4), ...be(1, 4), ...nan4, ...be(0x7f800000, 4), ...be(0xff800000, 4)]);
    const inst = chunk('inst', [...nan4, 0, 127, 0, 127, ...nan4, ...be(0, 16)]);
    const mark = chunk('mark', [...be(0, 4), ...be(1, 4), ...be(0, 4), ...f64(NaN), ...be(0, 16)]);
    const peak = chunk('peak', [...be(0, 4), ...nan4, ...be(0, 8)]);
    const ldsc = chunk('ldsc', [...desc('lpcm', 2, 1, 16, 1, 0, Infinity).slice(12), ...be(0x640001, 4)]);
    // the smallest float there is, which makes every duration infinite
    for (const rate of [NaN, Infinity, -Infinity, 0, Number.MIN_VALUE]) for (const [lang, words] of [['en', 'not a usable number'], ['tr', 'kullanılabilir bir sayı değil']] as const) {
      const b = file(desc('lpcm', 4, 1, 32, 1, 1, rate), chan, inst, mark, peak, ldsc, pakt(0, 2, []), chunk('data', [0, 0, 0, 0, ...nan4, 0x7f, 0x80, 0, 0]));
      const m = run(caf, b, lang);
      expectCoverage(m, b.length);
      const d = diagnose(m, b, translator(lang));
      const said = JSON.stringify([m.fields.map((f) => f.val), parse(b, lang).tour, d]);
      expect(said).not.toMatch(/NaN|Infinity|∞/);
      expect(m.fields.filter((f) => f.val.includes(words))).toHaveLength(Number.isFinite(rate) ? 8 : 9);
      expect(d.status).toBe('suspicious');
    }
  });

  test('only a file that starts with “caff” and a small version is CAF', () => {
    expect(parse(new Uint8Array(chars('caffeine is a word')), 'en').fmt).not.toBe('CAF');
  });

  test('every cut inside the audio or a chunk before it is broken; cuts and 300 mutations stay covered', async () => {
    for (const p of PRESETS) {
      const b = await load('caf/' + p);
      for (let n = 4; n < b.length; n += n < 200 ? 1 : 13) {
        const c = b.slice(0, n);
        const m = run(caf, c);
        expectCoverage(m, n);
        // a chunk of unknown size has no end to miss
        if (p !== 'presets/stream.caf' || n < 112) expect([p, n, status(c)]).toEqual([p, n, 'broken']);
      }
      for (const c of mutations(b, 300)) expectCoverage(run(caf, c), c.length);
    }
  });

  test('hostile sizes and counts end quickly', () => {
    const big = (id: string, head: number[]) => {
      const n = 1 << 20;
      const b = new Uint8Array(n);
      b.set(file(desc('flac', 0, 0, 0), data(2), chunk(id, head, n - 100)));
      return b;
    };
    for (const b of [big('pakt', be(1n << 62n, 8)), big('info', be(0xffffffff, 4)), big('strg', be(60000, 4)), big('regn', [...be(0, 4), ...be(0xffffffff, 4)]), big('mark', [...be(0, 4), ...be(0xffffffff, 4)])]) {
      const at = performance.now();
      expectCoverage(run(caf, b), b.length);
      expect(performance.now() - at).toBeLessThan(1000);
    }
  });
});
