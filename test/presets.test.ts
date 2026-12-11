import { expect, test } from 'bun:test';
import { diagnose } from '../src/core/diagnose';
import { diffBlocks } from '../src/core/diff';
import { translator } from '../src/core/i18n';
import { presetsOf, safePath, sampleUrl } from '../src/core/presets';
import { FORMATS, parse } from '../src/formats';
import { formatPage } from '../src/site/page';
import { loadPresets } from '../src/site/presets';
import { blockRows, blockStrips } from '../src/view/compare';
import { expectCoverage, load } from './helpers';

const entry = { id: 'x', file: 'presets/x.webp', en: 'X', tr: 'X' };

test('manifest entries are checked and paths cannot leave the format folder', () => {
  expect(presetsOf([entry], 'webp')).toEqual([{ ...entry, note_en: undefined, note_tr: undefined }]);
  for (const file of ['../png/sample.png', 'presets/../../x', '/etc/passwd', './x', 'a//b', 'https://x.test/a', 'a\\b', '%2e%2e/x', ''])
    expect(() => presetsOf([{ ...entry, file }], 'webp')).toThrow();
  expect(() => presetsOf([entry, entry], 'webp')).toThrow(); // repeated id
  expect(() => presetsOf([{ ...entry, tr: '' }], 'webp')).toThrow();
  expect(() => presetsOf({}, 'webp')).toThrow();
  expect(safePath('presets/a.b-c_d.webp')).toBe(true);
});

test('every format with a manifest lists files that exist; formats without one have none', async () => {
  for (const f of FORMATS) await loadPresets(f.key); // throws on a bad or missing entry
  expect(await loadPresets('no-such-format')).toEqual([]);
  expect((await loadPresets('webp')).map((p) => p.id)).toEqual(['sample', 'lossy', 'lossless', 'alpha', 'animated', 'metadata']);
});

test('every WebP preset parses whole, with no gaps and no diagnosis errors', async () => {
  for (const p of await loadPresets('webp')) {
    const b = await load(`webp/${p.file}`);
    const m = parse(b, 'en');
    expect(m.fmt).toBe('WebP');
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(diagnose(m, b, translator('en')).findings.filter((x) => x.level !== 'info')).toEqual([]);
    expect(b.length).toBeLessThan(2048);
  }
});

test('compare links only open sample paths under the site root', () => {
  const root = new URL('https://fileanatomy.com/');
  expect(sampleUrl('samples/webp/presets/lossy.webp', root)?.href).toBe('https://fileanatomy.com/samples/webp/presets/lossy.webp');
  expect(sampleUrl('samples/webp/sample.webp', new URL('http://localhost:4203/base/'))?.pathname).toBe('/base/samples/webp/sample.webp');
  for (const v of [null, '', 'https://evil.test/samples/a', '//evil.test/samples/a', '/samples/a', 'samples/../x', 'samples/%2e%2e/x', 'assets/main.js', 'samples', 'samples/a\\..\\b', 'javascript:alert(1)'])
    expect(sampleUrl(v, root)).toBeNull();
});

test('block diff: lossy WebP against the same image with metadata', async () => {
  const a = await load('webp/presets/lossy.webp');
  const b = await load('webp/presets/metadata.webp');
  const d = diffBlocks(parse(a, 'en'), a, parse(b, 'en'), b);
  expect(d.map((c) => [c.name, c.kind])).toEqual([
    ['RIFF header', 'changed'], // the file size field
    ['VP8X chunk', 'added'],
    ['VP8 chunk', 'same'],
    ['EXIF chunk', 'added'],
    ['XMP chunk', 'added'],
  ]);
  const back = diffBlocks(parse(b, 'en'), b, parse(a, 'en'), a);
  expect(back.filter((c) => c.kind === 'removed').map((c) => c.name)).toEqual(['VP8X chunk', 'EXIF chunk', 'XMP chunk']);
  const l = await load('webp/presets/lossless.webp');
  const r = diffBlocks(parse(a, 'en'), a, parse(l, 'en'), l);
  expect(r.find((c) => c.name === 'VP8 chunk')!.kind).toBe('removed');
  expect(r.find((c) => c.name === 'VP8L chunk')!.kind).toBe('added');
  // HTML: strips label every kind, rows carry offsets for the hex window
  expect(blockStrips(d, a.length, b.length, 'tr')).toContain('3 yalnızca B’de');
  expect(blockRows(d, 'en')).toContain('class="bk-added"');
});

test('the WebP page renders preset tabs and the compare form in both languages', async () => {
  const f = FORMATS.find((x) => x.key === 'webp')!;
  const bytes = await load('webp/sample.webp');
  const en = await formatPage('en', f, bytes);
  expect(en).toContain('role="tablist"');
  expect(en).toContain('data-src="../samples/webp/presets/lossless.webp"');
  expect(en).toContain('Lossless (VP8L)');
  expect(en).toContain('<option value="samples/webp/presets/lossy.webp" selected>');
  expect(en).toContain('action="../compare/"');
  const tr = await formatPage('tr', f, bytes);
  expect(tr).toContain('Kayıpsız (VP8L)');
  expect(tr).toContain('Hazır örnekler');
  expect(tr).toContain('Yan yana karşılaştır');
  expect(tr).toContain('data-src="../../samples/webp/sample.webp"');
  expect(tr).toContain('action="../../tr/compare/"');
  const png = FORMATS.find((x) => x.key === 'png')!;
  // a format key with no manifest gets no preset tabs
  expect(await formatPage('en', { ...png, key: 'no-such-format' }, await load('png/sample.png'))).not.toContain('id="presets"');
});
