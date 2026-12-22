import { describe, expect, test } from 'bun:test';
import { apk, apkMatch, docx, docxMatch, pptx, pptxMatch, xlsx, xlsxMatch } from '../../src/formats/ooxml';
import { archiveEntries } from '../../src/core/archive';
import { FORMATS } from '../../src/formats';
import { zipSync } from 'fflate';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const CASES = [
  ['docx', docx, docxMatch, 'word/document.xml', 'DOCX'],
  ['xlsx', xlsx, xlsxMatch, 'xl/workbook.xml', 'XLSX'],
  ['pptx', pptx, pptxMatch, 'ppt/presentation.xml', 'PPTX'],
  ['apk', apk, apkMatch, 'classes.dex', 'APK'],
] as const;

describe('Office Open XML and APK', () => {
  for (const [key, parser, match, part, name] of CASES) {
    test(`${key}: ZIP records with part descriptions, contents tree, no gaps`, async () => {
      const b = await load(`${key}/sample.${key}`);
      expect(match(b)).toBe(true);
      const m = run(parser, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
      const f = m.fields.find((x) => x.name === 'File name' && x.val === part);
      expect(f?.desc).not.toBe('');
      expect(archiveEntries(name, b)?.some((e) => e.path === part)).toBe(true);
    });

    test(`${key}: matcher picks only its own sample`, async () => {
      for (const f of FORMATS) if (f.key !== key) expect(match(await load(f.sample))).toBe(false);
    });
  }

  test('apk: signing block pairs, padding and magic', async () => {
    const b = await load('apk/sample.apk');
    const m = run(apk, b);
    expect(m.fields.filter((f) => f.name === 'Pair ID').map((f) => f.val)).toEqual([
      '0x7109871A · APK Signature Scheme v2',
      '0xF05368C0 · APK Signature Scheme v3',
      '0x42726577 · Verity padding',
    ]);
    expect(field(m, 'Magic')?.val).toBe('APK Sig Block 42');
    expect(field(m, 'Alignment padding')).toBeDefined();
  });

  test('apk: a split package without classes.dex or resources.arsc; other ZIP files with a manifest are not one', () => {
    const text = new TextEncoder().encode('<manifest package="a.b"/>');
    const bin = new Uint8Array(3000).map((_, i) => (i * i) & 63);
    bin.set([3, 0, 8, 0]);
    const fmt = (files: Record<string, Uint8Array>, level: 0 | 9 = 9) => parse(zipSync(files, { level }), 'en').fmt;
    expect(fmt({ 'AndroidManifest.xml': text, 'lib/arm64-v8a/libx.so': bin })).toBe('APK');
    expect(fmt({ 'AndroidManifest.xml': bin })).toBe('APK');
    expect(fmt({ 'AndroidManifest.xml': bin }, 0)).toBe('APK');
    // an Android library: text manifest, classes.jar and jni/ instead of lib/
    expect(fmt({ 'AndroidManifest.xml': text, 'classes.jar': text, 'jni/arm64-v8a/libx.so': bin })).toBe('ZIP');
    expect(fmt({ 'AndroidManifest.xml': new Uint8Array() })).toBe('ZIP');
    expect(fmt({ 'lib/arm64-v8a/libx.so': bin })).toBe('ZIP');
  });

  test('truncation and mutations keep coverage', async () => {
    for (const [key, parser] of CASES) {
      const b = await load(`${key}/sample.${key}`);
      for (let n = 0; n <= b.length; n += 211) expectCoverage(run(parser, b.subarray(0, n)), n);
      for (const c of mutations(b, 100)) expectCoverage(run(parser, c), c.length);
    }
  });
});
