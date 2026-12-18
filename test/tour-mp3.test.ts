import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { mp3 } from '../src/formats/mp3';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/mp3/' + path));
/** Runs the MP3 parser directly: a file cut or padded with junk need not match MP3, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  mp3(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => tour(b, lang).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const cat = (...xs: ArrayLike<number>[]) => new Uint8Array(xs.flatMap((x) => Array.from(x)));
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const u32le = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
/** One frame of n bytes starting with the 4 header bytes h, the rest zero. */
const frame = (h: number[], n: number) => {
  const b = new Uint8Array(n);
  b.set(h);
  return b;
};
// MPEG-1 Layer III, 128 kbps, 44,100 Hz, joint stereo: 144 × 128,000 / 44,100 = 417.96, so 417 bytes
const H44 = [0xff, 0xfb, 0x90, 0x44];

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

describe('MP3 read-order tour', () => {
  test('sample: skip ID3v2, check the end for ID3v1, the header bit by bit, the Info header, then walk the frames', () => {
    const b = load('tone.mp3');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 10], [0x2b9, 128], [0x31, 2], [0x33, 1], [0x34, 1], [0x35, 9], [0x3e, 8], [0x46, 4], [0x4a, 4], [0x4e, 100], [0xb2, 4], [0xb6, 36], [0x109, 4], [0x271, 4]]);
    const s = say(b);
    expect(s[0]).toContain('00 00 00 27, is synchsafe, 7 bits per byte: 39. Skip it: 10 + 39 = 49, so the first frame should be at 0x31.');
    expect(s[1]).toContain('an ID3v1 tag, title “File Anatomy tone”. It is not audio, so the frames stop at 0x2B9.');
    expect(s[2]).toContain('version 00, MPEG-2.5; layer 01, Layer III; protection bit 1, so no CRC follows');
    expect(s[3]).toContain('bitrate index 3, 24 kbps in the MPEG-2/2.5 Layer II/III table; sample rate index 2, 32,000 / 4 = 8,000 Hz');
    expect(s[3]).toContain('72 × 24,000 / 8,000 + 0 = 216 bytes, so the next frame is at 0x31 + 216 = 0x109');
    expect(s[4]).toContain('channel mode 3, mono');
    expect(s[5]).toContain('It ends at 0x35 + 9 = 0x3E, where a Xing or Info header would start.');
    expect(s[6]).toContain('There is “Info” at 0x3E');
    expect(s[7]).toContain('6 × 576 / 8,000 = 0.432 s');
    expect(s[8]).toContain('0x31 + 648 = 0x2B9, where the whole frames stop');
    expect(s[9]).toContain('The entry for 50 % is 199: halfway through the duration lies 199/256 of the byte count after 0x31.');
    expect(s[11]).toContain('“Lavf lame” at 0xB6 starts a LAME extension');
    expect(s[12]).toContain('72 × 8,000 / 8,000 + 0 = 72 bytes and the next is at 0x151. Its main_data_begin, the first 8 bits of the side information, is 0');
    expect(s[13]).toContain('The last is at 0x271. This frame ends at 0x2B9, where the ID3v1 tag starts. Whole audio frames after the Info frame: 6, as its frame count says; 3,456 samples per channel. Duration: 3,456 / 8,000 = 0.432 s.');
    expect(say(b, 'tr')[13]).toContain('Süre: 3.456 / 8.000 = 0,432 saniye.');
    expect(say(b, 'tr')[3]).toContain('32.000 / 4 = 8.000 Hz');
    expect(say(b, 'tr')[0]).toContain('0x0 konumunda “ID3” var mı diye bak');
    expect(say(b, 'tr')[9]).toContain('%50 kaydı 199');
    same(b);
  });

  test('bare CBR frames: no tags, the first frame is audio', () => {
    const b = load('presets/cbr-no-xing.mp3');
    expect(at(b)).toEqual([[0x178, 128], [0, 2], [2, 1], [3, 1], [4, 9], [0xd, 59], [0x48, 4], [0x1b0, 4]]);
    const s = say(b);
    expect(s[0]).toContain('they do not start with “TAG”, so there is no ID3v1 tag');
    expect(s[4]).toContain('no “VBRI” at 0x0 + 36 = 0x24 either: this first frame is audio. Its main_data_begin, the first 8 bits of the side information, is 0');
    expect(s[5]).toContain('The other 59 bytes up to 0x48 are main data');
    expect(s[7]).toContain('This frame ends at 0x1F8, the end of the file. Whole audio frames: 7; 4,032 samples per channel. Duration: 4,032 / 8,000 = 0.504 s.');
    same(b);
  });

  test('MPEG-1 with CRC: the CRC-16 is checked over header bytes 3–4 and the side information', () => {
    const b = load('presets/mpeg1-crc.mp3');
    expect(at(b)).toEqual([[0x1c0, 128], [0, 2], [2, 1], [3, 1], [4, 2], [6, 17], [0x17, 121], [0x90, 4], [0x1b0, 4]]);
    const s = say(b);
    expect(s[1]).toContain('protection bit 0, so a CRC-16 follows the 4-byte header');
    expect(s[2]).toContain('144 × 32,000 / 32,000 + 0 = 144 bytes');
    expect(s[4]).toContain('0x474A. It covers header bytes 3 and 4 and the 17-byte side information; computed over them it is 0x474A, a match.');
    expect(s[5]).toContain('the first 9 bits of the side information');
    b[8]! ^= 1;
    expect(say(b)[4]).toContain(', so the frame is damaged.');
    same(b);
  });

  test('VBR with Xing: frame count, byte count, TOC, quality and the LAME extension', () => {
    const b = load('presets/vbr-xing.mp3');
    expect(at(b)).toEqual([[0x5b0, 128], [0, 2], [2, 1], [3, 1], [4, 17], [0x15, 8], [0x1d, 4], [0x21, 4], [0x25, 100], [0x89, 4], [0x8d, 36], [0x240, 4], [0x5a0, 4]]);
    const s = say(b);
    expect(s[5]).toContain('There is “Xing” at 0x15');
    expect(s[6]).toContain('4 × 1,152 / 32,000 = 0.144 s');
    expect(s[7]).toContain('0x0 + 1,584 = 0x630, where the whole frames stop');
    expect(s[10]).toContain('“LAME4.0” at 0x8D');
    expect(s[12]).toContain('Whole audio frames after the Xing frame: 4, as its frame count says');
    same(b);
  });

  test('truncated sample: each cut is named, and the Info header no longer matches', () => {
    const s = load('tone.mp3');
    expect(say(s.slice(0, 5))).toEqual(['The file starts with “ID3” but ends after 5 bytes, inside the 10-byte ID3v2 header: there is no audio.']);
    expect(say(s.slice(0, 30))[0]).toContain('That is past the end of the file at 0x1E: no audio follows.');
    expect(at(s.slice(0, 30))).toEqual([[0, 10]]);
    // the Info frame cut inside its TOC
    const toc = s.slice(0, 0x60);
    expect(at(toc).slice(-2)).toEqual([[0x4a, 4], [0x4e, 18]]);
    expect(last(toc)).toContain('The flags promise more fields, but the frame’s bytes stop at 0x60.');
    expect(say(toc)[3]).toContain('216 bytes, so the next frame is at 0x31 + 216 = 0x109. But the audio stops at 0x60, 169 bytes short of that: this frame is cut.');
    // cut inside an audio frame: the tag is gone, the last frame does not count
    const mid = s.slice(0, 0x200);
    expect(at(mid)[1]).toEqual([0x180, 128]);
    expect(last(mid)).toContain('The last is at 0x1E1. It needs 72 bytes, but only 31 bytes are left: it is cut and not counted. Whole audio frames after the Info frame: 3, but its frame count says 6; 1,728 samples per channel');
    expect(say(mid)[8]).toContain('0x31 + 648 = 0x2B9, but the whole frames stop at 0x1E1.');
    // cut inside the ID3v1 tag
    const tag = s.slice(0, s.length - 60);
    expect(at(tag).at(-1)).toEqual([0x2b9, 68]);
    expect(last(tag)).toBe('“TAG” at 0x2B9 with only 68 bytes left: an ID3v1 tag cut short, not audio.');
    for (const n of [1, 5, 10, 30, 0x31, 0x33, 0x35, 0x40, 0x60, 0xb6, 0x109, 0x10b, 0x200, s.length - 128, s.length - 60]) same(s.slice(0, n));
  });

  test('junk before the first frame, lost sync, an APEv2 tag and an ID3v1 tag at the end', () => {
    const items = new Array(10).fill(0x41);
    const ape = [...chars('APETAGEX'), ...u32le(2000), ...u32le(32 + items.length), ...u32le(1), ...u32le(0), 0, 0, 0, 0, 0, 0, 0, 0];
    const v1 = [...chars('TAG'), ...chars('Hi'), ...new Array(123).fill(0)];
    const b = cat([1, 2, 3], frame(H44, 417), [9, 9], frame(H44, 417), frame(H44, 417), items, ape, v1);
    const s = say(b);
    expect(at(b).slice(0, 3)).toEqual([[b.length - 128, 128], [b.length - 160, 32], [0, 3]]);
    expect(s[1]).toContain('Its size field at 0x4FE, 42, counts the items and this 32-byte footer: 0x512 − 42 = 0x4E8. The frames stop there.');
    expect(s[2]).toContain('No valid frame header at 0x0');
    expect(s[2]).toContain('the first is at 0x3, 3 bytes on');
    expect(s[4]).toContain('144 × 128,000 / 44,100 + 0 = 417 bytes (the division rounded down), so the next frame is at 0x3 + 417 = 0x1A4');
    expect(s[5]).toContain('channel mode 1, joint stereo');
    expect(at(b)[8]).toEqual([0x1a4, 2]);
    expect(s[8]).toContain('0x1A4 holds 09 09, not a valid frame header: sync is lost');
    expect(last(b)).toContain('This frame ends at 0x4E8, where the APEv2 tag starts. Whole audio frames: 3; 3,456 samples per channel. Duration: 3,456 / 44,100 ≈ 0.07837 s. On the way, 1 stretch of non-audio data, 2 bytes in all, was skipped.');
    same(b);
    // an APEv2 size that reaches before the audio is not trusted
    const wrong = b.slice();
    wrong.set(u32le(0x7fffffff), b.length - 160 + 12);
    expect(say(wrong)[1]).toContain('so the size is wrong and the frames are read on to 0x512');
    same(wrong);
    // a size smaller than the footer itself is wrong even when it lands inside the file
    const small = b.slice();
    small.set(u32le(10), b.length - 160 + 12);
    expect(say(small)[1]).toContain('The size is smaller than the 32-byte footer itself, so it is wrong');
    same(small);
  });

  test('a VBRI header 32 bytes after the header, and a frame cut in its header', () => {
    const f = frame(H44, 417);
    f.set(chars('VBRI'), 36);
    const b = cat(f, frame(H44, 417), [0xff, 0xfb]);
    const s = say(b);
    expect(s[4]).toContain('None is there, so check 0x0 + 36 = 0x24, 32 bytes after the header, for VBRI.');
    expect(at(b)[5]).toEqual([0x24, 4]);
    expect(s[5]).toContain('There is “VBRI” at 0x24');
    expect(s[6]).toContain('Its main_data_begin, the first 9 bits of the side information, is 0');
    expect(s[6]).toContain('Whole audio frames after the VBRI frame: 1');
    expect(last(b)).toBe('The audio ends 2 bytes into another frame header, which takes 4: that frame is cut off.');
    same(b);
  });

  test('a single frame, Layer II, and a file of no audio', () => {
    // MPEG-1 Layer II, 192 kbps, 48,000 Hz, stereo: no side information, so no Xing check
    const l2 = frame([0xff, 0xfd, 0xa4, 0x00], 576);
    expect(at(l2)).toEqual([[448, 128], [0, 2], [2, 1], [3, 1], [4, 572]]);
    expect(say(l2)[2]).toContain('192 kbps in the MPEG-1 Layer II table; sample rate index 1, 48,000 Hz');
    expect(say(l2)[2]).toContain('144 × 192,000 / 48,000 + 0 = 576 bytes');
    expect(last(l2)).toContain('quantised subband samples. This site does not decode them. This is the only frame. This frame ends at 0x240, the end of the file. Whole audio frames: 1; 1,152 samples per channel.');
    same(l2);
    const junk = new Uint8Array(200).fill(7);
    expect(last(junk)).toContain('No 11 sync bits start a valid frame header at 0x0, and scanning on to 0xC8 finds none: there is no audio.');
    same(junk);
  });

  test('regressions: a cut footer, a cut CRC, free format, a changed header, a lone Xing frame, a two-hour duration', () => {
    // ID3v2.4 with a footer the file cuts: nothing is read after the tag
    const foot = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0x10, 0, 0, 0, 4, 0, 0, 0, 0, 0x33, 0x44, 0x49, 4, 0]);
    expect(at(foot)).toEqual([[0, 10]]);
    same(foot);
    // a CRC header cut right after its 4 bytes: no step lies past the end, so the tally is kept
    for (const crc of [new Uint8Array([0xff, 0xfa, 0x18, 0xc4]), new Uint8Array([0xff, 0xfa, 0x18, 0xc4, 0x47])]) {
      expect(tour(crc).every((s) => s.o + s.n <= crc.length)).toBe(true);
      expect(last(crc)).toContain('There is no whole audio frame, so no duration follows.');
      same(crc);
    }
    // free format is valid MPEG audio, not junk
    const free = frame([0xff, 0xfb, 0x00, 0x44], 600);
    expect(last(free)).toContain('has bitrate index 0: free format');
    same(free);
    // only the protection bit changes: the fields named still repeat
    const prot = cat(frame(H44, 417), frame([0xff, 0xfa, 0x90, 0x44], 417));
    expect(say(prot)[6]).toContain('version, layer, sample rate and channel mode repeat the first frame’s');
    const mode = cat(frame(H44, 417), frame([0xff, 0xfb, 0x90, 0x04], 417));
    expect(say(mode)[6]).toContain('its channel mode differs from the first frame’s');
    expect(say(mode, 'tr')[6]).toContain('kanal kipi ilk çerçeveninkinden farklı');
    same(mode);
    // a lone Xing frame with a frame count of 0: there is no audio frame at all
    const x = frame(H44, 417);
    x.set([...chars('Xing'), 0, 0, 0, 1], 36);
    expect(say(x)[5]).toContain('Its flags, 0x1, say frame count follows.');
    expect(last(x)).toContain('This is the only frame. This frame ends at 0x1A1, the end of the file. There is no whole audio frame');
    same(x);
    // two hours: the duration is grouped like every other number
    const hours = frame([0xff, 0xe3, 0x18, 0xc4], 72);
    hours.set([...chars('Info'), 0, 0, 0, 1, 0, 0x01, 0x86, 0xa0], 13);
    expect(say(hours)[6]).toContain('100,000 × 576 / 8,000 = 7,200 s');
    expect(say(hours, 'tr')[6]).toContain('= 7.200 saniye');
  });
});
