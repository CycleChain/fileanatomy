import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { mkv } from '../src/formats/mkv';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/mkv/' + path));
/** Runs the Matroska parser directly, so a cut file is toured even when it no longer matches. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  mkv(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => tour(b, lang).map((s) => s.say);

/** An element with a 1-byte size (n < 127) or an unknown size. */
const el = (id: number[], body: Uint8Array | number[], unknown = false) => new Uint8Array([...id, unknown ? 0xff : 0x80 | body.length, ...body]);
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of xs) out.set(x, (p += x.length) - x.length);
  return out;
};
const ebml = (doc: string) => el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [...new TextEncoder().encode(doc)]));
const UNKNOWN_SEGMENT = new Uint8Array([0x18, 0x53, 0x80, 0x67, 0xff]);

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('Matroska read-order tour', () => {
  test('sample: header VINTs, SeekHead arithmetic, Info, Tracks, Tags, Cues through the SeekHead, then the cluster', () => {
    const b = load('sample.mkv');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 5], [0x15, 11], [0x28, 12], [0x34, 5], [0x3f, 14], [0x79, 9], [0xd5, 18], [0x10b, 11], [0x116, 5], [0x121, 89], [0x17a, 5], [0x4aa, 5], [0x4b5, 17], [0x1d4, 6], [0x1e0, 3], [0x1e3, 7], [0x347, 355], [0x4aa, 5]]);
    const s = say(b);
    expect(s[0]).toContain('byte 0x1A has 3 zero bits before the first 1, so the ID is 4 bytes');
    expect(s[0]).toContain('byte 0xA3 (binary 10100011): 0 zero bits before the first 1, so the size is 1 byte long; without that marker bit the value is 35');
    expect(s[1]).toContain('DocType "matroska", written to version 4; a reader needs version 2 or later');
    expect(s[2]).toContain('byte 0x01 (binary 00000001): 7 zero bits before the first 1, so the size is 8 bytes long; without that marker bit the value is 1,189');
    expect(s[2]).toContain('0x34 + 1,189 = 0x4D9, the end of the file');
    expect(s[3]).toContain('4 Seek entries: Info → 0xD5, Tracks → 0x116, Tags → 0x17A, Cues → 0x4AA');
    expect(s[4]).toContain('0x34 + 161 = 0xD5, where the Info element starts');
    expect(s[5]).toContain('0x79 + 9 + 83 = 0xD5');
    expect(s[6]).toContain('TimestampScale 1,000,000');
    expect(s[7]).toContain('1,000 units × 1,000,000 ns = 1 s');
    expect(s[9]).toContain('TrackNumber 1, TrackType 1 (video), CodecID V_MJPEG, no CodecPrivate');
    expect(s[11]).toContain('0x34 + 1,142 = 0x4AA, past the first Cluster');
    expect(s[12]).toContain('0x34 + 416 = 0x1D4, a Cluster');
    expect(s[12]).toContain('0x1DA + 9 = 0x1E3, the SimpleBlock');
    expect(s[13]).toContain('the only Cluster');
    expect(s[15]).toContain('VINT 0x81, 1 byte, value 1 (V_MJPEG)');
    expect(s[15]).toContain('Flags 0x80: keyframe, no lacing. The frame data follows: 349 bytes from 0x1EA');
    expect(s[16]).toContain('0 + 500 = 500 units = 0.5 s');
    expect(s[17]).toContain('already read through the SeekHead');
    expect(s[17]).toContain('The Segment and the file end at 0x4D9.');
    const tr = say(b, 'tr');
    expect(tr[2]).toContain('Verisi 0x34 konumundan 0x34 + 1.189 = 0x4D9 konumuna, yani dosyanın sonuna kadar sürer.');
    expect(tr[16]).toContain('0 + 500 = 500 birim = 0,5 saniye');
    same(b);
  });

  test('FLAC: CodecPrivate is read as its own step and starts with fLaC', () => {
    const b = load('presets/flac-audio.mka');
    expect(at(b).slice(9, 11)).toEqual([[0x10c, 123], [0x15d, 42]]);
    const s = say(b);
    expect(s[9]).toContain('TrackType 2 (audio), CodecID A_FLAC.');
    expect(s[10]).toContain('CodecPrivate, 42 bytes: setup data the A_FLAC decoder gets before the first frame; it starts with "fLaC"');
    expect(s[13]).toContain('0x34 + 428 = 0x1E0, a Cluster');
    same(b);
  });

  test('Opus: OpusHead, two SimpleBlocks summed up, then the BlockGroup with its BlockDuration', () => {
    const b = load('presets/opus-audio.mka');
    expect(at(b).slice(-5)).toEqual([[0x1e4, 3], [0x1e7, 6], [0x21f, 43], [0x24a, 39], [0x271, 5]]);
    const s = say(b);
    expect(s[10]).toContain('it starts with "OpusHead"');
    expect(s[17]).toContain('1 more block, read the same way; the last, at 0x21F, has relative timestamp 21');
    expect(s[18]).toContain('BlockGroup, 37 bytes, holding a Block');
    expect(s[18]).toContain('0 + 41 = 41 units = 0.041 s. Flags 0x00, no lacing. It has no ReferenceBlock');
    expect(s[18]).toContain('BlockDuration 7 units = 0.007 s');
    same(b);
  });

  test('subtitles: two TrackEntries, and the subtitle is a BlockGroup on track 2', () => {
    const b = load('presets/subtitles.mkv');
    expect(at(b).slice(8, 11)).toEqual([[0x100, 6], [0x10c, 89], [0x165, 56]]);
    const s = say(b);
    expect(s[8]).toContain('2 TrackEntries');
    expect(s[10]).toContain('Track 2 of 2, at 0x165: TrackNumber 2, TrackType 17 (subtitle), CodecID S_TEXT/UTF8');
    expect(at(b)[17]).toEqual([0x32a, 14]);
    expect(s[17]).toContain('VINT 0x82, 1 byte, value 2 (S_TEXT/UTF8)');
    expect(s[17]).toContain('BlockDuration 500 units = 0.5 s');
    expect(say(b, 'tr')[10]).toContain('TrackType 17 (altyazı)');
    same(b);
  });

  test('a cut file says where it ends', () => {
    const b = load('sample.mkv');
    expect(say(b.subarray(0, 16)).at(-1)).toBe('The file ends at 0x10, before any Segment: there is no media to read.');
    expect(say(b.subarray(0, 0x30)).at(-1)).toContain('The file ends inside the element header at 0x28, where the Segment should start');
    expect(say(b.subarray(0, 0x35)).at(-1)).toBe('The file ends inside the element header at 0x34: it was cut short.');
    // the Info header is there but cut, so the Seek entry is not wrong
    expect(say(b.subarray(0, 0xd6))[4]).toContain('0x34 + 161 = 0xD5, where the file ends inside an element header: it was cut short.');
    // a cluster cut before its Timestamp does not lack one
    const head = say(b.subarray(0, 0x1da));
    expect(head.at(-2)).toBe('The readable part of this Cluster, up to 0x1DA, has no Timestamp: block times cannot be worked out.');
    expect(head.at(-1)).toContain('The readable part of this Cluster, up to 0x1DA, holds no block.');
    // a parent the file cuts gives a lower bound, and a cut entry claims nothing about the part that is gone
    expect(say(b.subarray(0, 57))[3]).toContain('SeekHead, 64 bytes: no complete Seek entry before the end of the file.');
    expect(say(b.subarray(0, 80))[3]).toContain('SeekHead, 64 bytes: at least 2 Seek entries: Info → 0xD5.');
    expect(say(b.subarray(0, 231))[6]).not.toContain('no Duration');
    const flac = say(load('presets/flac-audio.mka').subarray(0, 312));
    expect(flac.at(-2)).toBe('Track 1, at 0x10C: TrackNumber 1, CodecID A_FLAC. It runs past the end of the file at 0x138: the file was cut short or the size is wrong.');
    const cue = say(b.subarray(0, 0x4b4));
    expect(cue.some((s) => s.includes('at least 0'))).toBe(false);
    expect(say(b.subarray(0, 0x4b8)).find((s) => s.startsWith('First CuePoint'))).toContain('First CuePoint: no complete CueTime');
    // the last block of a cut cluster is only the last one left
    expect(say(b.subarray(0, 0x350)).at(-1)).toContain('1 more block, read the same way; the last readable one, at 0x347');
    const tracks = say(b.subarray(0, 300));
    expect(tracks.at(-2)).toContain('It runs past the end of the file at 0x12C');
    expect(tracks.at(-1)).toBe('No Cluster comes before the end of the file: there are no frames to play. The file ends at 0x12C, before the Segment’s end at 0x4D9: it was cut short.');
    const cluster = tour(b.subarray(0, 600));
    expect(cluster.at(-1)!.o).toBe(0x1e3);
    expect(cluster.at(-1)!.say).toContain('The frame data follows: 110 bytes from 0x1EA');
    expect(cluster.at(-1)!.say).toContain('The file ends at 0x258, before the Segment’s end at 0x4D9');
    // the Cues the SeekHead names are gone, and no step points past the end
    expect(cluster.some((s) => s.say.includes('past the first Cluster'))).toBe(false);
    for (let n = 1; n <= b.length; n++) same(b.subarray(0, n));
  });

  test('a TrackEntry without a CodecID still has its number', () => {
    const b = load('sample.mkv').slice();
    b[0x145] = 0xec; // CodecID 0x86 becomes a Void
    const s = say(b);
    expect(s[9]).toContain('TrackNumber 1, TrackType 1 (video), no CodecID');
    expect(s[15]).toContain('VINT 0x81, 1 byte, value 1. Relative timestamp');
    same(b);
  });

  test('Tracks and Info after the cluster still name the track and set the timestamp unit', () => {
    const block = el([0xa3], [0x81, 0x00, 0x05, 0x80, 1, 2, 3]);
    const cluster = el([0x1f, 0x43, 0xb6, 0x75], cat(el([0xe7], [0x10]), block));
    const info = el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], [0x03, 0xe8]));
    const tracks = el([0x16, 0x54, 0xae, 0x6b], el([0xae], cat(el([0xd7], [1]), el([0x86], [...new TextEncoder().encode('A_X')]))));
    const b = cat(ebml('matroska'), UNKNOWN_SEGMENT, cluster, info, tracks);
    const s = say(b);
    expect(s.find((x) => x.includes('SimpleBlock'))).toContain('value 1 (A_X). Relative timestamp, a signed 16-bit number: 5, so 16 + 5 = 21 units = 0.000021 s');
    same(b);
  });

  test('an EBML header of unknown size is named, not read past', () => {
    const b = cat(el([0x1a, 0x45, 0xdf, 0xa3], [], true).subarray(0, 5), el([0x42, 0x82], [...new TextEncoder().encode('matroska')]), UNKNOWN_SEGMENT);
    expect(say(b).at(-1)).toBe('The EBML header must have a known size: with this one a reader cannot tell where the Segment starts.');
    same(b);
  });

  test('non-integer values keep their digits and use a real minus sign', () => {
    const b = load('sample.mkv').slice();
    new DataView(b.buffer).setFloat64(0x10b + 3, 1000.5);
    expect(say(b)[7]).toBe('Duration, a 64-bit float: 1000.5 units × 1,000,000 ns = 1.0005 s.');
    b[0x1e7] = 0xff; // relative timestamp of the first block: 0xFF00 = −256
    expect(say(b)[15]).toContain('0 + −256 = −256 units = −0.256 s');
    same(b);
  });

  test('a SeekHead entry that points at the wrong bytes is called wrong', () => {
    const b = load('sample.mkv').slice();
    b[0x4c] = 160;
    expect(say(b)[4]).toContain('0x34 + 160 = 0xD4, but no Info element starts there: the entry is wrong.');
    same(b);
  });

  test('unknown-size Segment and Clusters end at the next Cluster, and later clusters are summed up', () => {
    const block = el([0xa3], [0x81, 0x00, 0x05, 0x80, 1, 2, 3]);
    const cluster = (ts: number) => cat(el([0x1f, 0x43, 0xb6, 0x75], [], true).subarray(0, 5), el([0xe7], [ts]), block);
    const b = cat(ebml('matroska'), UNKNOWN_SEGMENT, cluster(0x10), cluster(0x20), cluster(0x30));
    expect(at(b)).toEqual([[0, 5], [5, 11], [0x10, 5], [0x15, 5], [0x1a, 3], [0x1d, 6], [0x26, 34]]);
    const s = say(b);
    expect(s[2]).toContain('byte 0xFF (binary 11111111): 0 zero bits before the first 1, so the size is 1 byte long; every value bit is 1, which means the size is unknown');
    expect(s[3]).toContain('the first of 3 Clusters');
    expect(s[3]).toContain('it ends where the next level-1 element starts, at 0x26');
    expect(s[5]).toContain('value 1, which no TrackEntry has');
    expect(s[5]).toContain('16 + 5 = 21 units = 0.021 s');
    expect(s[6]).toBe('2 more Clusters from 0x26 to 0x48, each read the same way: its Timestamp, then its blocks. The last starts at timestamp 48 (0.048 s). The Segment has no size, so it ends with the file at 0x48.');
    same(b);
  });

  test('a long run of elements stops inside the step cap and the read budget', () => {
    const b = cat(ebml('matroska'), UNKNOWN_SEGMENT, ...Array.from({ length: 60_000 }, () => el([0xec], [])));
    const s = tour(b);
    expect(s.at(-2)!.say).toContain('49,980 more elements');
    expect(s.at(-1)!.say).toContain('This tour stops reading after 50,000 element headers');
    same(b);
  });

  test('mutations keep the tour inside the file in both languages', () => {
    const b = load('presets/opus-audio.mka');
    for (const c of mutations(b, 300)) {
      const en = tour(c);
      expect(tour(c, 'tr').map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      expect(en.length).toBeLessThan(MAX_STEPS);
      for (const s of en) expect(s.o + s.n <= c.length && !/undefined|NaN|Infinity/.test(s.say)).toBe(true);
    }
  });
});
