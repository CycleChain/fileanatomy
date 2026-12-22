import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Field, Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { loadPresets } from '../../src/site/presets';
import { partValue } from '../../src/view/bits';
import { expectCoverage, load } from '../helpers';

const KEYS = ['wav', 'rf64', 'caf', 'flac', 'ogg', 'aac', 'mp3', 'mov', 'mp4', 'avi', 'mkv', 'webm'];
const name = (k: string) => FORMATS.find((f) => f.key === k)!.name;
const check = (b: Uint8Array) => diagnose(parse(b, 'en'), b, translator('en'));

/** The value of the named part of a flags field, read from the file's bytes. */
function bit(m: Model, b: Uint8Array, field: string, part: string, nth = 0) {
  const f = m.fields.filter((x) => x.name === field && x.bits)[nth] as Field;
  expect(f).toBeDefined();
  const p = f.bits!.find((x) => x.name === part)!;
  expect(p).toBeDefined();
  return partValue(b.subarray(f.o, f.o + f.n), f.le ?? true, p);
}

describe('audio/video presets', () => {
  for (const key of KEYS)
    test(`every ${key} preset parses whole, with no gaps and a healthy diagnosis`, async () => {
      const list = await loadPresets(key);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[0]!.id).toBe('sample');
      for (const p of list) {
        const b = await load(`${key}/${p.file}`);
        const m = parse(b, 'en');
        expect([p.id, m.fmt]).toEqual([p.id, name(key)]);
        expect(m.err).toBe('');
        expectCoverage(m, b.length);
        expect(m.fields.filter((f) => f.k === 'gap' || f.bad).map((f) => f.name)).toEqual([]);
        expect(diagnose(m, b, translator('en')).findings.filter((x) => x.level !== 'info')).toEqual([]);
        expect(b.length).toBeLessThan(p.id === 'sample' ? 65536 : 8192);
      }
    });
});

describe('audio/video bit fields', () => {
  test('WAV: the 5.1 channel mask names six speakers', async () => {
    const b = await load('wav/presets/extensible-5.1.wav');
    const m = parse(b, 'en');
    for (const s of ['Front left', 'Front right', 'Front centre', 'Low frequency (LFE)', 'Back left', 'Back right']) expect(bit(m, b, 'Channel mask', s)).toBe(1);
    expect(bit(m, b, 'Channel mask', 'Side left')).toBe(0);
  });

  test('FLAC: block header, packed STREAMINFO and frame header bits', async () => {
    const b = await load('flac/presets/hires-24bit.flac');
    const m = parse(b, 'en');
    expect(bit(m, b, 'Last-block flag / type', 'Last block', 0)).toBe(0);
    expect(bit(m, b, 'Last-block flag / type', 'Last block', 1)).toBe(1);
    expect(bit(m, b, 'Stream properties', 'Sample rate')).toBe(96000);
    expect(bit(m, b, 'Stream properties', 'Bits per sample − 1')).toBe(23);
    expect(bit(m, b, 'Sync code', 'Sync code')).toBe(0x7ffc);
    expect(bit(m, b, 'Block size / sample rate', 'Sample rate code')).toBe(11);
    expect(bit(m, b, 'Channels / sample size', 'Sample size code')).toBe(6);
    const s = await load('flac/presets/stereo.flac');
    expect(bit(parse(s, 'en'), s, 'Channels / sample size', 'Channel assignment')).toBe(8);
  });

  test('Ogg: BOS and EOS page flags, Vorbis block sizes', async () => {
    const b = await load('ogg/sample.opus');
    const m = parse(b, 'en');
    expect(bit(m, b, 'Header type', 'BOS', 0)).toBe(1);
    expect(bit(m, b, 'Header type', 'EOS', 2)).toBe(1);
    const v = await load('ogg/presets/vorbis.ogg');
    expect(bit(parse(v, 'en'), v, 'Block sizes', 'blocksize_1')).toBe(11);
  });

  test('AAC: ADTS header bits', async () => {
    const b = await load('aac/presets/stereo-48khz.aac');
    const m = parse(b, 'en');
    expect(bit(m, b, 'Sync word', 'syncword')).toBe(0xfff);
    expect(bit(m, b, 'Sync word', 'protection_absent')).toBe(1);
    expect(bit(m, b, 'Profile and sample rate', 'Sampling frequency index')).toBe(3);
    const f = m.fields.find((x) => x.name === 'Channels and frame length')!;
    expect(bit(m, b, 'Channels and frame length', 'aac_frame_length')).toBe(m.fields.find((x) => x.o > f.o && x.name === 'Sync word')!.o - f.o + 3);
    expect(bit(m, b, 'Channels and frame length', 'Channel configuration bits 1–0')).toBe(2);
  });

  test('MP3: frame header, ID3v2 and Xing flags', async () => {
    const b = await load('mp3/presets/mpeg1-crc.mp3');
    const m = parse(b, 'en');
    expect(bit(m, b, 'Sync / version / layer', 'Version')).toBe(3);
    expect(bit(m, b, 'Sync / version / layer', 'Layer')).toBe(1);
    expect(bit(m, b, 'Sync / version / layer', 'Protection bit')).toBe(0);
    expect(bit(m, b, 'Channel mode', 'Channel mode')).toBe(3);
    const s = await load('mp3/tone.mp3');
    const t = parse(s, 'en');
    expect(bit(t, s, 'VBR flags', 'Seek TOC')).toBe(1);
    expect(bit(t, s, 'Flags', 'Unsynchronisation')).toBe(0);
  });

  test('MP4 and QuickTime: track header flags and packed language', async () => {
    for (const p of ['mp4/sample.mp4', 'mov/sample.mov']) {
      const b = await load(p);
      const m = parse(b, 'en');
      const tk = m.fields.findIndex((f) => f.name === 'Flags' && f.bits?.some((x) => x.name === 'track_enabled'));
      expect(tk).toBeGreaterThan(0);
      expect(partValue(b.subarray(m.fields[tk]!.o, m.fields[tk]!.o + 3), false, { at: 0, name: '' })).toBe(1);
    }
    const b = await load('mp4/sample.mp4');
    const m = parse(b, 'en');
    expect(String.fromCharCode(...['First letter', 'Second letter', 'Third letter'].map((x) => bit(m, b, 'Language', x) + 0x60))).toBe(m.fields.find((f) => f.name === 'Language')!.val.slice(-3));
  });

  test('AVI: main header flags', async () => {
    const b = await load('avi/sample.avi');
    const m = parse(b, 'en');
    expect(bit(m, b, 'Flags', 'AVIF_HASINDEX')).toBe(1);
    expect(bit(m, b, 'Flags', 'AVIF_ISINTERLEAVED')).toBe(1);
  });

  test('Matroska and WebM: SimpleBlock and Block flags', async () => {
    const w = await load('webm/presets/vp9.webm');
    const m = parse(w, 'en');
    expect(bit(m, w, 'Block flags', 'Keyframe', 0)).toBe(1);
    expect(bit(m, w, 'Block flags', 'Keyframe', 1)).toBe(0);
    const s = await load('mkv/presets/subtitles.mkv');
    const k = parse(s, 'en');
    const block = k.fields.filter((f) => f.name === 'Block flags').find((f) => !f.bits!.some((x) => x.name === 'Keyframe'));
    expect(block?.bits?.map((x) => x.name)).toEqual(['Invisible', 'Lacing']);
  });
});

describe('audio/video truncation', () => {
  const samples = KEYS.map((k) => FORMATS.find((f) => f.key === k)!.sample);
  for (const s of samples)
    test(`${s} is healthy whole and broken when cut at 30, 60 and 90%`, async () => {
      const b = await load(s);
      expect(check(b).status).toBe('healthy');
      for (const r of [0.3, 0.6, 0.9]) {
        const n = Math.floor(b.length * r);
        expect([n, check(b.subarray(0, n)).status]).toEqual([n, 'broken']);
      }
    });

  test('cut at a structure boundary', async () => {
    // Ogg: whole pages but no EOS page
    const o = await load('ogg/sample.opus');
    const last = parse(o, 'en').fields.filter((f) => f.name === 'Capture pattern').at(-1)!.o;
    expect(check(o.subarray(0, last)).status).toBe('broken');
    // FLAC: metadata complete, frames missing
    const f = await load('flac/presets/hires-24bit.flac');
    const first = parse(f, 'en').fields.find((x) => x.name === 'Sync code')!.o;
    expect(check(f.subarray(0, first)).status).toBe('broken');
    // Matroska: an EBML header with no Segment
    const k = await load('mkv/sample.mkv');
    const seg = parse(k, 'en').fields.find((x) => x.name === 'Segment')!.o;
    expect(check(k.subarray(0, seg)).status).toBe('broken');
    // MP3: the Xing header counts frames that are missing
    const x = await load('mp3/presets/vbr-xing.mp3');
    const frames = parse(x, 'en').fields.filter((y) => y.name === 'Sync / version / layer');
    expect(check(x.subarray(0, frames.at(-1)!.o)).status).toBe('broken');
  });
});
