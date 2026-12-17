import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { builder } from '../src/core/model';
import { translator } from '../src/core/i18n';
import { ogg } from '../src/formats/ogg';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/ogg/' + path));
/** Runs the parser directly, so a throw fails the test and files without “OggS” at 0 are read too. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  ogg(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => tour(b, lang).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

const u16 = (x: number) => [x & 255, x >> 8];
const u32 = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
/** One page with its CRC; `lacing` and `data` are given as stored. */
const page = (f: number, g: bigint, serial: number, seq: number, lacing: number[], data: number[]) => {
  const p = [...chars('OggS'), 0, f, ...Array.from({ length: 8 }, (_, i) => Number((g >> BigInt(8 * i)) & 255n)), ...u32(serial), ...u32(seq), 0, 0, 0, 0, lacing.length, ...lacing, ...data];
  let c = 0;
  for (const x of p) c = ((c << 8) ^ CRC[((c >>> 24) ^ x) & 255]!) >>> 0;
  p.splice(22, 4, ...u32(c));
  return p;
};
/** The lacing values of one whole packet. */
const lace = (n: number) => [...new Array(Math.floor(n / 255)).fill(255), n % 255];
/** A page that holds whole packets only. */
const pk = (f: number, g: bigint, serial: number, seq: number, ...packets: number[][]) => page(f, g, serial, seq, packets.flatMap((x) => lace(x.length)), packets.flat());
const head = (ch: number, ps: number) => [...chars('OpusHead'), 1, ch, ...u16(ps), ...u32(48000), 0, 0, 0];
const tags = (vendor: string) => [...chars('OpusTags'), ...u32(vendor.length), ...chars(vendor), ...u32(0)];
const opus = (...pages: number[][]) => new Uint8Array(pages.flat());
const audio = [0x78, 1, 2, 3];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  if (b.length) expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('Ogg read-order tour', () => {
  test('Opus: page header, lacing, OpusHead, OpusTags, first audio packet, then the last granule', () => {
    const b = load('sample.opus');
    expect(at(b)).toEqual([[0, 27], [0x1b, 1], [0x1c, 19], [0x2f, 28], [0x4b, 46], [0x79, 33], [0x9a, 69], [0x7f, 8]]);
    const s = say(b);
    expect(s[0]).toContain('header type 0x2 (BOS), granule position 0, serial 0x0, page sequence 0');
    expect(s[0]).toContain('it matches');
    expect(s[1]).toContain('1 packet of 19 bytes. Page size: 27 + 1 + 19 = 47 bytes, so the next page starts at 0x2F');
    expect(s[2]).toContain('Version 1, 1 channel, pre-skip 312 samples, input rate 48,000 Hz (for information only: Opus counts its granule positions at 48 kHz');
    expect(s[4]).toContain('“OpusTags”, vendor “ffmpeg”, 1 comment');
    expect(s[5]).toContain('6 packets; the first 4 are 69, 59, 53 and 51 bytes. Page size: 27 + 6 + 321 = 354 bytes, so the next page starts at 0x1DB, the end of the file');
    expect(s[6]).toContain('TOC 0x78 · config 15 · Hybrid FB 20 ms');
    expect(s[7]).toContain('the page at 0x79, read above. Its granule position is 5,112');
    expect(s[7]).toContain('(5,112 − 312) / 48,000 = 0.1 s');
    expect(s[7]).not.toContain('EOS');
    expect(say(b, 'tr')[7]).toContain('(5.112 − 312) / 48.000 = 0,1 saniye');
    same(b);
  });

  test('Opus stereo: two channels and the stereo bit of the TOC', () => {
    const b = load('presets/opus-stereo.opus');
    expect(at(b).slice(5)).toEqual([[0x79, 31], [0x98, 96], [0x7f, 8]]);
    const s = say(b);
    expect(s[2]).toContain('2 channels');
    expect(s[5]).toContain('4 packets of 96, 88, 60 and 71 bytes');
    expect(s[6]).toContain('Hybrid FB 20 ms stereo');
    expect(s[7]).toContain('(3,192 − 312) / 48,000 = 0.06 s');
  });

  test('Vorbis: three header packets, the setup header spanning 255s, granule over the rate', () => {
    const b = load('presets/vorbis.ogg');
    expect(at(b)).toEqual([[0, 27], [0x1b, 1], [0x1c, 30], [0x3a, 41], [0x63, 45], [0x90, 3247], [0xd3f, 31], [0xd5e, 468], [0xd45, 8]]);
    const s = say(b);
    expect(s[2]).toContain('2 channels, 8,000 Hz, bit rates (maximum, nominal, minimum) unset, unset, unset, block sizes 2,048 and 2,048 samples');
    expect(s[3]).toContain('2 packets of 45 and 255 × 12 + 187 = 3,247 bytes. Page size: 27 + 14 + 3,292 = 3,333 bytes');
    expect(s[4]).toContain('type 3, the Vorbis comment header, with vendor “ffmpeg”, 1 comment');
    expect(s[5]).toContain('Header packet 3 at 0x90, 3,247 bytes: type 5');
    expect(s[7]).toContain('lowest bit is 0');
    expect(s[8]).toContain('448 / 8,000 = 0.056 s');
    expect(say(b, 'tr')[3]).toContain('255 × 12 + 187 = 3.247 byte');
    same(b);
  });

  test('FLAC in Ogg: the mapping header and STREAMINFO, VORBIS_COMMENT, a frame sync', () => {
    const b = load('presets/flac.oga');
    expect(at(b)).toEqual([[0, 27], [0x1b, 1], [0x1c, 51], [0x4f, 28], [0x6b, 39], [0x92, 28], [0xae, 198], [0x98, 8]]);
    const s = say(b);
    expect(s[2]).toContain('mapping version 1.0, 1 more header packet');
    expect(s[2]).toContain('8,000 Hz, 1 channel, 16 bits per sample, total samples not stored');
    expect(s[4]).toContain('type 4 (VORBIS_COMMENT), 35 bytes long, marked as the last metadata block, with vendor “ffmpeg”');
    expect(s[6]).toContain('sync code FF F8, fixed block size');
    expect(s[7]).toContain('400 / 8,000 = 0.05 s');
    same(b);
  });

  test('every truncation of every sample keeps both languages on the same bytes', () => {
    for (const p of ['sample.opus', 'presets/opus-stereo.opus', 'presets/vorbis.ogg', 'presets/flac.oga']) {
      const b = load(p);
      const step = b.length > 1000 ? 7 : 1;
      for (let n = 0; n <= b.length; n += step) same(b.slice(0, n));
    }
  });

  test('truncation is said where it falls', () => {
    const b = load('sample.opus');
    expect(last(b.slice(0, 20))).toContain('“OggS” is at 0x0, but a page header needs 27 bytes and only 20 bytes remain');
    expect(say(b.slice(0, 0x2a))[1]).toContain('past the end of the file at 0x2A: the page is cut short');
    expect(last(b.slice(0, 0x2a))).toContain('this page holds only 14 bytes of the 19 its header needs; the file ends inside it');
    expect(last(b.slice(0, 0x60))).toContain('Header packet 2 at 0x4B, 46 bytes: the file ends inside it');
    // the audio page is cut, so the last whole page left is the OpusTags page with granule 0
    const cut = b.slice(0, 0x100);
    expect(at(cut).at(-1)).toEqual([0x2f + 6, 8]);
    expect(last(cut)).toContain('not more than the pre-skip of 312, so there is nothing to play');
    expect(last(cut)).toContain('lacks the EOS flag');
    expect(last(cut)).toContain('passes over the page of this stream after it');
    expect(last(load('presets/vorbis.ogg').slice(0, 0x200))).toContain('Header packet 3 at 0x90, 3,247 bytes: the file ends inside it');
    // a page header cut after the last page
    const tail = new Uint8Array([...b, ...chars('OggS'), 0, 0]);
    expect(last(tail)).toContain('ends in a partial page header at 0x1DB');
    same(tail);
  });

  test('lacing past the end and a table that ends with 255', () => {
    const b = opus(page(2, 0n, 1, 0, new Array(200).fill(255), [])).slice(0, 27 + 50);
    expect(say(b)[1]).toContain('The 200 lacing values need 200 bytes, but the file ends after 50 of them, so the page cannot be read');
    expect(last(b)).toContain('The file ends before the data of the first packet');
    same(b);
    const open = opus(page(2, 0n, 1, 0, [255, 255], new Array(510).fill(0)));
    expect(say(open)[1]).toContain('All are 255, so 255 × 2 = 510 bytes of a packet continue on the next page');
    same(open);
  });

  test('a header packet across pages is joined; fields that cross the page are not read', () => {
    const t = tags('lavf');
    const body = [...t, ...new Array(600 - t.length).fill(65)];
    const b = opus(pk(2, 0n, 7, 0, head(1, 0)), page(0, 0n, 7, 1, [255, 255], body.slice(0, 510)), page(1, 0n, 7, 2, [90], body.slice(510)), pk(4, 960n, 7, 3, audio));
    const s = say(b);
    expect(s[4]).toContain('Header packet 2 at 0x4C, 600 bytes: “OpusTags”, vendor “lavf”, 0 comments');
    expect(s[4]).toContain('It goes on over 1 more page to');
    expect(s[3]).toContain('255 × 2 = 510 bytes of a packet continue on the next page');
    expect(last(b)).toContain('(960 − 0) / 48,000 = 0.02 s');
    same(b);
    const far = [...chars('OpusTags'), ...u32(1000), ...new Array(592).fill(65)];
    const c = opus(pk(2, 0n, 7, 0, head(1, 0)), page(0, 0n, 7, 1, [255, 255], far.slice(0, 510)), page(1, 0n, 7, 2, [90], far.slice(510)), pk(4, 960n, 7, 3, audio));
    expect(say(c)[4]).toContain('vendor and comment fields cross onto the next page');
    same(c);
  });

  test('two logical streams: the second serial is named and the first is followed', () => {
    const b = opus(pk(2, 0n, 1, 0, head(1, 312)), pk(2, 0n, 2, 0, head(2, 312)), pk(0, 0n, 1, 1, tags('a')), pk(0, 0n, 2, 1, tags('b')), pk(4, 9912n, 1, 2, audio), pk(4, 960n, 2, 2, audio));
    const s = say(b);
    expect(s[3]).toContain('The page at 0x2F has serial 0x2 and the BOS flag: this file holds 2 logical streams');
    expect(s[3]).toContain('this tour follows serial 0x1');
    expect(last(b)).toContain('last page of serial 0x1: the page at 0xB8');
    expect(last(b)).toContain('so the stream starts at sample 8,952. Opus counts it at 48 kHz, so the duration is (9,912 − 8,952 − 312) / 48,000 = 0.0135 s');
    same(b);
  });

  test('junk before and between pages is skipped and counted', () => {
    const s = load('sample.opus');
    const b = new Uint8Array([1, 2, 0x4f, 3, 4, ...s.slice(0, 0x79), 9, 9, 9, ...s.slice(0x79)]);
    expect(at(b)[0]).toEqual([0, 4]);
    expect(say(b)[0]).toContain('finds it at 0x5, skipping 5 bytes');
    expect(last(b)).toContain('3 bytes of the file lie outside any page');
    same(b);
    const none = new Uint8Array(chars('not an ogg file'));
    expect(last(none)).toContain('it is nowhere in the file');
    same(none);
  });

  test('damaged headers are said, not passed over', () => {
    const crc = load('sample.opus');
    crc[0x75]! ^= 1;
    expect(say(crc)[3]).toContain('CRC does not match');
    expect(last(crc)).toContain('the page at 0x79');
    const first = load('sample.opus');
    first[0x2a]! ^= 1;
    expect(say(first)[0]).toContain('it does not match, so libogg would drop the page');
    const wrong = opus(pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, [...chars('OpusTagz'), 0, 0, 0, 0]), pk(4, 960n, 1, 2, audio));
    expect(last(wrong)).toContain('should start with “OpusTags” but starts with 4F 70 75 73 54 61 67 7A');
    const short = opus(pk(2, 0n, 1, 0, head(1, 0).slice(0, 10)));
    expect(last(short)).toContain('this page holds only 10 bytes of the 19 its header needs. A player cannot set up the decoder');
    const nobos = opus(pk(0, 0n, 1, 0, head(1, 0)), pk(4, 0n, 1, 1, tags('x')));
    expect(say(nobos)[0]).toContain('The BOS flag is not set');
    expect(last(nobos)).toContain('No audio packet follows the headers');
    expect(last(nobos)).toContain('nothing to play');
    const ver = load('sample.opus');
    ver[4] = 1;
    expect(say(ver)[0]).toContain('Version 1 is not 0; libogg rejects such pages');
    for (const x of [crc, first, wrong, short, nobos, ver]) same(x);
  });

  test('the last page with a granule is used; -1 and rate 0 give no false length', () => {
    const b = opus(pk(2, 0n, 1, 0, head(1, 100)), pk(0, 0n, 1, 1, tags('x')), pk(0, 4900n, 1, 2, audio), page(4, 0xffffffffffffffffn, 1, 3, [255], new Array(255).fill(0)));
    expect(last(b)).toContain('the page at 0x5C, read above. Its granule position is 4,900');
    expect(last(b)).toContain('(4,900 − 3,940 − 100) / 48,000 ≈ 0.01792 s');
    expect(last(b)).toContain('lacks the EOS flag');
    expect(last(b)).toContain('passes over the page of this stream after it');
    same(b);
    const span = opus(pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, tags('x')), page(0, 0xffffffffffffffffn, 1, 2, [255], new Array(255).fill(0x78)), page(5, 1060n, 1, 3, [10], new Array(10).fill(0)));
    expect(say(span)[5]).toContain('granule position −1 (no packet ends on it)');
    expect(say(span)[6]).toContain('Decode the first audio packet at 0x78, 265 bytes');
    expect(last(span)).toContain('the page at 0x177. Its granule position is 1,060');
    same(span);
    const v = [1, ...chars('vorbis'), ...u32(0), 1, ...u32(0), ...u32(0), ...u32(0), ...u32(0), 0x88, 1];
    const zero = opus(pk(2, 0n, 1, 0, v), pk(0, 0n, 1, 1, [3, ...chars('vorbis'), ...u32(0), ...u32(0), 1], [5, ...chars('vorbis')]), pk(4, 100n, 1, 2, [0, 1]));
    expect(last(zero)).toContain('sample rate of 0, so the granule cannot be turned into seconds');
    same(zero);
    const speex = opus(pk(2, 0n, 1, 0, [...chars('Speex   '), 1, 2, 3]), pk(4, 8000n, 1, 1, [1, 2]));
    expect(say(speex)[2]).toContain('the Speex magic. This tour does not decode this codec');
    expect(last(speex)).toContain('does not know what this codec counts in the granule');
    same(speex);
  });

  test('many pages are summed up, and past the page limit the tour says so', () => {
    const pages = [pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, tags('x'))];
    for (let i = 0; i < 60; i++) pages.push(pk(i === 59 ? 4 : 0, BigInt(960 * (i + 1)), 1, i + 2, audio));
    const b = opus(...pages);
    expect(say(b).at(-2)).toContain('58 more pages of serial 0x1 lie between');
    expect(last(b)).toContain('(57,600 − 0) / 48,000 = 1.2 s');
    same(b);
    const many = opus(pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, tags('x')), ...Array.from({ length: 10_000 }, (_, i) => page(0, 0n, 1, i + 2, [], [])));
    expect(last(many)).toContain('lists only the first 10,000 pages');
    same(many);
  });

  test('a stream that starts after sample 0, a chain, a negative granule and one page left are said right', () => {
    // 2 one-frame 20 ms packets (960 samples each) end on a page with granule 10,000: playback starts at 8,080
    const late = opus(pk(2, 0n, 1, 0, head(1, 312)), pk(0, 0n, 1, 1, tags('x')), pk(0, 10_000n, 1, 2, audio, audio), pk(0, 10_960n, 1, 3, audio), pk(4, 11_920n, 1, 4, audio));
    expect(last(late)).toContain('its packets hold 1,920 samples, so the stream starts at sample 8,080');
    expect(last(late)).toContain('(11,920 − 8,080 − 312) / 48,000');
    expect(say(late).at(-2)).toContain('1 more page of serial 0x1 lies between');
    expect(say(late, 'tr').at(-2)).toContain('akışın 1 sayfası daha var');
    same(late);
    const chain = opus(pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, tags('x')), pk(4, 960n, 1, 2, audio), pk(2, 0n, 2, 0, head(1, 0)), pk(0, 0n, 2, 1, tags('y')), pk(4, 960n, 2, 2, audio));
    const c = say(chain);
    expect(c.join(' ')).not.toContain('picks the stream it can play');
    expect(c.at(-2)).toContain('To show the length of this first link');
    expect(c.at(-1)).toContain('This file chains 2 logical streams one after another; a player plays them in turn');
    same(chain);
    const neg = opus(pk(2, 0n, 1, 0, head(1, 0)), pk(0, 0n, 1, 1, tags('x')), pk(0, 960n, 1, 2, audio), pk(4, 1n << 63n, 1, 3, audio));
    expect(last(neg)).toContain('the page at 0x5C, read above. Its granule position is 960');
    expect(last(neg)).toContain('has no usable granule position');
    same(neg);
    const v = [1, ...chars('vorbis'), ...u32(0), 1, ...u32(8000), ...u32(0), ...u32(0), ...u32(0), 0x88, 1];
    const vlate = opus(pk(2, 0n, 1, 0, v), pk(0, 0n, 1, 1, [3, ...chars('vorbis'), ...u32(0), ...u32(0), 1], [5, ...chars('vorbis')]), pk(4, 80_000n, 1, 2, [0, 1], [0, 2]));
    expect(last(vlate)).toContain('This assumes the stream starts at sample 0');
    same(vlate);
  });

  test('300 mutations of each sample keep the tour sound', () => {
    for (const p of ['sample.opus', 'presets/vorbis.ogg', 'presets/flac.oga']) for (const c of mutations(load(p), 300)) same(c);
  });
});
