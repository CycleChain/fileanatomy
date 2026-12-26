import { expect, test } from 'bun:test';
import { LANGS } from '../src/core/i18n';
import { CATEGORIES, FORMATS } from '../src/formats';
import { categoryPage, comparePage, formatPage, homePage, pathOf } from '../src/site/page';

test('every format belongs to a known category and every category has a format', () => {
  for (const f of FORMATS) expect(CATEGORIES.map((c) => c.key)).toContain(f.category);
  for (const c of CATEGORIES) expect(FORMATS.some((f) => f.category === c.key)).toBe(true);
});

test('English lives at the root and Turkish under /tr/', () => {
  expect(pathOf('en')).toBe('');
  expect(pathOf('en', 'png')).toBe('png/');
  expect(pathOf('tr', 'images')).toBe('tr/images/');
});

test('pages declare their language, link both languages and use relative asset paths', async () => {
  const png = FORMATS.find((f) => f.key === 'png')!;
  const bytes = new Uint8Array(await Bun.file(`samples/${png.sample}`).arrayBuffer());
  for (const lang of LANGS) {
    for (const html of await Promise.all([homePage(lang), categoryPage(lang, CATEGORIES[0]!), formatPage(lang, png, bytes)])) {
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain('hreflang="en"');
      expect(html).toContain('hreflang="tr"');
      expect(html).not.toContain('href="/');
    }
  }
  const tr = await formatPage('tr', png, bytes);
  expect(tr).toContain('IHDR bloğu');
  expect(tr).toContain('"@type":"FAQPage"');
  expect(tr).toContain('<summary>');
  expect(await formatPage('en', png, bytes)).toContain('IHDR chunk');
});

test('a format page is headed by what people search for and links the other formats of its category', async () => {
  const png = FORMATS.find((f) => f.key === 'png')!;
  const html = await formatPage('en', png, new Uint8Array(await Bun.file(`samples/${png.sample}`).arrayBuffer()));
  expect(html).toContain('<h1>PNG file format</h1>');
  expect(html).toContain('<h2 id="more-h">Image file formats</h2>');
  for (const f of FORMATS.filter((x) => x.category === 'images' && x !== png)) expect(html).toContain(`<li><a href="../${f.key}/">`);
});

test('the compare page exists in both languages and the home page links to it', async () => {
  for (const lang of LANGS) {
    const html = await comparePage(lang);
    expect(html).toContain(`<link rel="canonical" href="https://fileanatomy.com/${pathOf(lang, 'compare')}">`);
    expect(html).toContain('hreflang="x-default"');
    expect(html).toContain('cw-on-drop="compare#drop"');
    expect(html).toContain('cw-action="compare#open"');
    expect(html).not.toContain('href="/');
    expect(await homePage(lang)).toContain('compare/"');
  }
  expect(await comparePage('tr')).toContain('İki dosyayı karşılaştır');
  expect(await homePage('en')).toContain('cw-on-drop="viewer#drop"');
});

test('README and SPEC.md list every format', async () => {
  const readme = await Bun.file('README.md').text();
  const spec = await Bun.file('SPEC.md').text();
  expect(readme).toContain(`Supported formats (${FORMATS.length})`);
  for (const f of FORMATS) {
    expect(readme).toContain(`[${f.name}](SPEC.md#`);
    expect(spec).toContain(`### ${f.name}`);
  }
});
