import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { gather } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { swf, swfEntries, swfMatch } from '../../src/formats/swf';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const PRESETS = ['sample', 'presets/zlib', 'presets/as3', 'presets/lzma', 'presets/video', 'presets/cut'];
const status = (b: Uint8Array) => diagnose(run(swf, b), b, translator('en')).status;
const le = (n: number, x: number) => Array.from({ length: n }, (_, i) => Math.floor(x / 256 ** i) & 255);
const tag = (code: number, data: number[] = []) => (data.length < 63 ? [...le(2, (code << 6) | data.length), ...data] : [...le(2, (code << 6) | 63), ...le(4, data.length), ...data]);
/** An uncompressed movie with an empty stage and the given tags. */
const movie = (...tags: number[][]) => {
  const body = [0, 0, 12, 1, 0, ...tags.flat()];
  return Uint8Array.from([0x46, 0x57, 0x53, 10, ...le(4, 8 + body.length), ...body]);
};
const open = async (b: Uint8Array, k = 0) => {
  const e = swfEntries(b)![k]!;
  return unpack(new Uint8Array(gather(b, e.data!)), e.data!, 'en');
};

describe('swf', () => {
  test('sample: header, tags by frame, and what they hold', async () => {
    const b = await load('swf/sample.swf');
    expect(swfMatch(b)).toBe(true);
    const m = run(swf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(status(b)).toBe('healthy');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Frame 1', 'Frame 2', 'End']);
    expect(field(m, 'Frame size')?.val).toBe('160 × 120 px');
    expect(field(m, 'Frame rate')?.val).toBe('12 fps');
    expect(field(m, 'Attributes')?.val).toBe('Has metadata');
    expect(field(m, 'Background colour')?.val).toBe('#F4F1EA');
    expect(field(m, 'Bounds')?.val).toBe('60 × 40 px');
    expect(field(m, 'JPEG image')?.n).toBe(549);
    expect(field(m, 'Sound format')?.val).toBe('MP3, 22 kHz, 16 bit, mono');
    expect(field(m, 'Export name')?.val).toBe('beep');
    expect(field(m, 'ActionGetURL')?.val).toBe('"https://fileanatomy.com/", "_blank"');
    expect(field(m, 'ActionStop')?.n).toBe(1);
  });

  test('ActionScript 3: flags, bytecode version, classes, bitmap and data', async () => {
    const m = run(swf, await load('swf/presets/as3.swf'));
    expect(field(m, 'Attributes')?.val).toBe('ActionScript 3');
    expect(field(m, 'ABC major version')?.val).toBe('46');
    expect(field(m, 'Class name')?.val).toBe('Main');
    expect(field(m, 'Scene name')?.val).toBe('Scene 1');
    expect(field(m, 'Bitmap format')?.val).toBe('5 (32 bit ARGB)');
    expect(field(m, 'Embedded data')?.n).toBe(33);
  });

  test('packed movies say what is inside, and open as the FWS movie they were made from', async () => {
    for (const [packed, plain, name] of [['zlib', 'sample', 'Deflate data'], ['lzma', 'presets/as3', 'LZMA data']] as const) {
      const b = await load(`swf/presets/${packed}.swf`);
      const want = await load(`swf/${plain}.swf`);
      const m = run(swf, b);
      expectCoverage(m, b.length);
      expect(field(m, name)?.val).toContain(`unpacks to ${want.length - 8} byte`);
      expect(status(b)).toBe('healthy');
      expect(archiveEntries('SWF', b)?.map((e) => [e.path, e.size])).toEqual([['movie.swf', want.length]]);
      const out = await open(b);
      expect(out.warn).toBe('');
      expect(Buffer.from(out.b).equals(want)).toBe(true);
    }
    expect(field(run(swf, await load('swf/presets/zlib.swf')), 'Adler-32')?.val).toContain('valid');
  });

  test('damage: a wrong checksum, a cut and a corrupt stream', async () => {
    const b = await load('swf/presets/zlib.swf');
    const sum = b.slice();
    sum[b.length - 1]! ^= 1;
    expect(field(run(swf, sum), 'Adler-32')).toMatchObject({ bad: 'value' });
    expect((await open(sum)).warn).toContain('Adler-32');
    const cut = b.subarray(0, 900);
    expect([status(cut), run(swf, cut).short]).toEqual(['broken', 900]);
    const bad = b.slice();
    bad[10] = 0xff;
    expect(field(run(swf, bad), 'Deflate data')).toMatchObject({ bad: 'error' });
    const more = Uint8Array.from([...b, 1, 2, 3]);
    expect(run(swf, more).fields.at(-1)).toMatchObject({ n: 3, tail: true });
    const lz = await load('swf/presets/lzma.swf');
    expect(run(swf, lz.subarray(0, 200)).short).toBe(200);
  });

  test('contents: images, sounds and data are the files that went in', async () => {
    const b = await load('swf/sample.swf');
    expect(swfEntries(b)!.map((e) => e.path)).toEqual(['image-2.jpg', 'sound-3.mp3']);
    expect([...(await open(b)).b.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect([...(await open(b, 1)).b.subarray(0, 2)]).toEqual([0xff, 0xf3]);
    const as3 = await load('swf/presets/as3.swf');
    expect(new TextDecoder().decode((await open(as3)).b)).toBe('Bytes a program carries with it.\n');
    const video = await load('swf/presets/video.swf');
    expect(swfEntries(video)!.map((e) => e.path)).toEqual(['stream.mp3']);
    expect((await open(video)).b[0]).toBe(0xff);
    expect(swfEntries(movie(tag(1), tag(0)))).toBeNull();
  });

  test('old JPEGs: shared tables are joined, a wrong start marker is left out, alpha is apart', async () => {
    const tables = [0xff, 0xd8, 0xff, 0xdb, 1, 0xff, 0xd9];
    const image = [0xff, 0xd8, 0xff, 0xda, 2, 0xff, 0xd9];
    const old = movie(tag(8, tables), tag(6, [1, 0, ...image]), tag(0));
    expect([...(await open(old)).b]).toEqual([...tables.slice(0, -2), ...image.slice(2)]);
    const wrong = movie(tag(21, [1, 0, 0xff, 0xd9, 0xff, 0xd8, ...image]), tag(0));
    expect([...(await open(wrong)).b]).toEqual(image);
    const alpha = movie(tag(35, [1, 0, ...le(4, image.length), ...image, 7, 7, 7]), tag(0));
    expect([...(await open(alpha)).b]).toEqual(image);
    expect(field(run(swf, alpha), 'Alpha channel (zlib)')?.n).toBe(3);
  });

  test('a length that lies: the data that came out counts', async () => {
    for (const p of ['zlib', 'lzma']) {
      const b = await load(`swf/presets/${p}.swf`);
      const want = (await open(b)).b;
      for (const d of [1, -1, -want.length]) {
        const c = b.slice();
        c.set(le(4, want.length + d), 4);
        const m = run(swf, c);
        expect(field(m, 'File length')?.bad).toBe('warn');
        expect(field(m, p === 'zlib' ? 'Deflate data' : 'LZMA data')?.bad).toBeUndefined();
        const out = await open(c);
        expect([out.warn, out.b.length]).toEqual(['', want.length]);
      }
    }
    // LZMA data that stops early, with a packed length that agrees
    const lz = (await load('swf/presets/lzma.swf')).slice(0, -60);
    lz.set(le(4, lz.length - 17), 8);
    expect(field(run(swf, lz), 'LZMA data')?.bad).toBe('error');
    const plain = movie(tag(21, [1, 0, 0xff, 0xd8, 0xff, 0xda, 2, 0xff, 0xd9]), tag(1), tag(0));
    plain.fill(0, 4, 8);
    expect(swfEntries(plain)?.map((e) => e.path)).toEqual(['image-1.jpg']);
  });

  test('odd images: a wrong start marker in the tables, too little data, a PNG in DefineBits', async () => {
    const tables = [0xff, 0xd9, 0xff, 0xd8, 0xff, 0xd8, 0xff, 0xdb, 1, 0xff, 0xd9];
    const image = [0xff, 0xd8, 0xff, 0xda, 2, 0xff, 0xd9];
    expect([...(await open(movie(tag(8, tables), tag(6, [1, 0, ...image]), tag(0)))).b]).toEqual([0xff, 0xd8, 0xff, 0xdb, 1, ...image.slice(2)]);
    expect(swfEntries(movie(tag(8, tables), tag(6, [1, 0, 0xff, 0xd9, 0xff, 0xd8]), tag(0)))).toBeNull();
    const png = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10];
    const e = movie(tag(8, tables), tag(6, [1, 0, ...png]), tag(0));
    expect([swfEntries(e)![0]!.path, ...(await open(e)).b]).toEqual(['image-1.png', ...png]);
  });

  test('a tag that leaves its sprite has not left the file', () => {
    const b = movie(tag(39, [1, 0, 1, 0, ...tag(9, [1, 2, 3]).slice(0, 2)]), tag(1), tag(0));
    expect(run(swf, b).fields.some((f) => f.bad === 'eof')).toBe(false);
    expect(run(swf, b).fields.some((f) => f.bad === 'error')).toBe(true);
    expect(field(run(swf, movie(tag(45, [15, 15, 0, 1]), tag(0))), 'Playback format')?.val).toBe('44 kHz, 16 bit, stereo');
  });

  test('strings without an end do not make the file slow, and endless sound blocks are no sound', () => {
    const b = new Uint8Array(16_000_000).fill(0x41);
    b.set(movie(...Array.from({ length: 19_000 }, () => tag(43, [0x41])), [...le(2, 63), ...le(4, 10_000_000)]));
    const start = performance.now();
    run(swf, b);
    expect(performance.now() - start).toBeLessThan(2500);
    expect(swfEntries(movie(tag(18, [0x2f, 0x2f, 1, 0]), ...Array.from({ length: 70_000 }, () => tag(19, [1, 0, 0, 0, 5])), tag(0)))).toBeNull();
  });

  test('every tag code with too little or odd data keeps coverage', () => {
    for (let code = 0; code < 96; code++) {
      for (const n of [0, 1, 2, 3, 5, 8, 13, 26, 70]) {
        for (const fill of [0, 1, 0x41, 0xff]) {
          const b = movie(tag(code, new Array(n).fill(fill)), tag(1), tag(0));
          const m = run(swf, b);
          expectCoverage(m, b.length);
          expect(m.fields.filter((f) => f.k === 'gap' || /NaN|undefined|Infinity/.test(f.val + f.name))).toEqual([]);
        }
      }
    }
  });

  test('length too long, too short, no End tag, data after End', () => {
    const b = movie(tag(1), tag(0));
    b[4] = 200;
    expect(field(run(swf, b), 'File length')).toMatchObject({ bad: 'eof' });
    b[4] = 15;
    expectCoverage(run(swf, b), b.length);
    expect(run(swf, b).fields.at(-1)).toMatchObject({ tail: true });
    expect(run(swf, movie(tag(1))).soft).toBe(true);
    expect(field(run(swf, movie(tag(0), [1, 2, 3, 4])), 'Data after the End tag')?.n).toBe(4);
  });

  test('matcher: SWF only, and not text or a movie of impossible length', async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    for (const s of ['FWS is a word', 'CWS\n12345678', 'ZWS']) expect(swfMatch(enc(s))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'swf') expect(swfMatch(await load(f.sample))).toBe(false);
  });

  test('truncations and mutations keep coverage, and both languages the same fields', async () => {
    for (const p of PRESETS) {
      const b = await load(`swf/${p}.swf`);
      for (let n = 0; n <= b.length; n += n < 500 ? 1 : 37) {
        expectCoverage(run(swf, b.subarray(0, n)), n);
        swfEntries(b.subarray(0, n));
      }
      for (const c of mutations(b, 200)) {
        const m = run(swf, c);
        expectCoverage(m, c.length);
        swfEntries(c);
        expect(m.fields.some((f) => /NaN|Infinity|undefined/.test(f.val + f.name))).toBe(false);
        expect(run(swf, c, 'tr').fields.map((f) => f.o)).toEqual(m.fields.map((f) => f.o));
      }
    }
  });

  test('a movie of many tags is capped, and packs small', () => {
    const plain = movie(...Array.from({ length: 21_000 }, () => tag(1)), tag(0));
    expect(field(run(swf, plain), 'More tags')?.n).toBe(1000 * 2 + 2);
    const b = Uint8Array.from([0x43, ...plain.subarray(1, 8), ...zlibSync(plain.subarray(8))]);
    expect(field(run(swf, b), 'Deflate data')?.val).toContain('21000 frames, 21001 tags');
  });
});
