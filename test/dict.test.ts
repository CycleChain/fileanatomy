import { expect, test } from 'bun:test';
import { LANGS, translator } from '../src/core/i18n';
import { FORMATS } from '../src/formats';
import { MAGIC } from '../src/core/carve';
import { adler32, decode, parseHex, varint } from '../src/site/decode';
import { bytesText, dictionary, entryMarkdown, entryPath, entryTitle, firstSentence, moreTitle, SECTIONS, sigSlug } from '../src/site/dict';
import type { Entry } from '../src/site/dict';
import { TERMS } from '../src/site/glossary';
import { identify } from '../src/site/identify';
import { PATTERNS } from '../src/site/patterns';
import { identifyData } from '../src/site/dict';
import { searchIndex, sectionLlms } from '../src/site/llms';
import { dictEntryPage, dictIndexPage, formatPage, pathOf, SITE } from '../src/site/page';
import { BYTES } from '../src/site/signatures';

const en = translator('en');
const tr = translator('tr');
const all = async () => {
  const d = await dictionary();
  return SECTIONS.flatMap((s) => d[s]);
};

test('every dictionary entry has English and Turkish text', async () => {
  for (const e of await all()) {
    for (const f of [e.name, e.lead, ...(e.more ? [e.more] : [])]) {
      expect(f(en).trim().length, `${e.section}/${e.slug}`).toBeGreaterThan(0);
      expect(f(tr).trim().length, `${e.section}/${e.slug}`).toBeGreaterThan(0);
    }
    // the answer comes first: a factual opening sentence
    expect(e.lead(en)).toMatch(/^\S.{20,}?[.!?](\s|$)/);
    if (e.section !== 'glossary') expect(e.lead(en) + e.lead(tr)).toMatch(/\b[0-9A-F]{2}(?: [0-9A-F]{2})+\b/);
    if (e.lead(en) !== e.lead(tr)) continue;
    throw new Error(`${e.slug}: Turkish lead is the English one`);
  }
});

test('glossary has 30 to 60 terms and 30 or more of them are shown in real fields', async () => {
  const d = await dictionary();
  expect(d.glossary.length).toBeGreaterThanOrEqual(30);
  expect(d.glossary.length).toBeLessThanOrEqual(60);
  expect(d.glossary.filter((e) => e.page).length).toBeGreaterThanOrEqual(30);
  for (const e of d.glossary) for (const s of e.see ?? []) expect(d.get('glossary', s), `${e.slug} → ${s}`).toBeDefined();
  for (const e of [...d.magic, ...d.pattern]) for (const s of e.terms) expect(d.get('glossary', s), `${e.slug} → ${s}`).toBeDefined();
});

test('every signature comes from the carve table or a matcher, and its sample really has the magic at its offset', async () => {
  const d = await dictionary();
  for (const [k, magic] of MAGIC) {
    const e = d.magic.find((x) => x.keys.includes(k) && (x.slug === sigSlug(magic) || x.slug === sigSlug('\0' + magic)));
    expect(e, k).toBeDefined();
  }
  for (const e of d.magic) {
    expect(e.hits.length > 0).toBe(e.page);
    const needle = parseHex(e.code);
    for (const h of e.hits) {
      const o = e.off! < 0 ? h.s.bytes.length + e.off! : e.off!;
      expect(h.o).toBe(o);
      expect([...h.s.bytes.subarray(o, o + needle.length)]).toEqual([...needle]);
      // and the format's own matcher accepts that sample
      expect(FORMATS.find((f) => f.key === h.s.key)!.match(h.s.bytes), `${e.slug} in ${h.s.path}`).toBe(true);
    }
  }
  // the URL slug is the first four bytes, as the spec fixes it
  expect(d.get('magic', '89-50-4e-47')!.page).toBe(true);
  expect(d.get('magic', '4d-5a')!.keys).toEqual(['pe']);
});

test('pattern and term pages show bytes that really are in their samples', async () => {
  const d = await dictionary();
  for (const e of [...d.pattern, ...d.glossary]) {
    expect(e.hits.length > 0).toBe(e.page);
    for (const h of e.hits) expect(h.o + h.n).toBeLessThanOrEqual(h.s.bytes.length);
  }
  for (const p of PATTERNS)
    for (const h of d.get('pattern', p.slug)!.hits) {
      const got = Buffer.from(h.s.bytes.subarray(h.o, h.o + h.n)).toString('hex');
      expect(p.hex, `${p.slug} in ${h.s.path}`).toContain(got);
    }
  // a byte order mark is never claimed in the middle of binary data
  const bom = d.get('pattern', 'utf-8-bom')!;
  for (const h of bom.hits) expect(h.o === 0 || d.model(h.s, 'en').fields.some((f) => f.o === h.o && f.k === 'str')).toBe(true);
  // the slugs other pages link to exist
  for (const [s, slug] of [['pattern', 'cafebabe'], ['pattern', 'utf-8-bom'], ['pattern', 'deadbeef'], ['glossary', 'leb128'], ['glossary', 'endianness'], ['glossary', 'crc-32']] as const) expect(d.get(s, slug), slug).toBeDefined();
});

test('decoders give the textbook values', () => {
  expect(varint(parseHex('E5 8E 26')).u).toBe(624485n);
  expect(varint(parseHex('81 00'), true).u).toBe(128n);
  expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
  expect(decode('crc32', '123456789', false)[0]).toBe('CRC-32: 0xCBF43926');
  expect(decode('leb128', '7F', false)[1]).toBe('Signed LEB128: -1');
  expect(decode('endian', '01 02 03 04', true)).toContain('u32 LE: 67305985 (0x04030201)');
  expect(decode('unixtime', '80 8E 0A 66', false)[1]).toBe('UTC: 2024-04-01T10:37:52Z');
  expect(decode('dosdate', '00 50 21 58', false)).toEqual(['Date: 2024-01-01', 'Time: 10:00:00']);
});

test('the identify tool finds signatures at their offset and prefers the longer byte order mark', async () => {
  const d = await dictionary();
  const data = identifyData(d, 'en');
  const png = identify(parseHex('89 50 4E 47 0D 0A 1A 0A 00 00 00 0D'), data, false);
  expect(png[0]).toMatchObject({ kind: 'sig', at: 0, home: true, p: 'magic/89-50-4e-47/' });
  const u32 = identify(parseHex('FF FE 00 00 41 00 00 00'), data, false).map((h) => h.name);
  expect(u32).toContain('UTF-32 LE byte order mark');
  expect(u32).not.toContain('UTF-16 LE byte order mark');
  const inner = identify(parseHex('00 11 22 50 4B 03 04 14 00'), data, false).find((h) => h.kind === 'sig')!;
  expect(inner).toMatchObject({ at: 3, home: false });
  // a DMG trailer counts only when the bytes are a whole file
  const dmg = d.sample('dmg').bytes;
  expect(identify(dmg, data, true).some((h) => h.p === 'magic/6b-6f-6c-79/' && h.home)).toBe(true);
});

test('dictionary pages: unique titles, canonical, hreflang, JSON-LD that parses and links to the site nodes', async () => {
  const d = await dictionary();
  const titles = new Map<string, string>();
  const pages: [string, string][] = [];
  for (const lang of LANGS) {
    for (const s of SECTIONS) {
      pages.push([pathOf(lang, s), await dictIndexPage(lang, s)]);
      for (const e of d[s].filter((x) => x.page)) pages.push([pathOf(lang, `${s}/${e.slug}`), await dictEntryPage(lang, e, [])]);
    }
    for (const f of FORMATS.slice(0, 6)) pages.push([pathOf(lang, f.key), await formatPage(lang, f, d.sample(f.key).bytes)]);
  }
  for (const [path, html] of pages) {
    const title = /<title>([^<]*)<\/title>/.exec(html)![1]!;
    expect(titles.get(title), `${path} repeats the title of ${titles.get(title)}`).toBeUndefined();
    titles.set(title, path);
    expect(html).toContain(`<link rel="canonical" href="https://fileanatomy.com/${path}">`);
    for (const l of ['en', 'tr', 'x-default']) expect(html).toContain(`hreflang="${l}"`);
    expect(html).not.toContain('href="/');
    const desc = /<meta name="description" content="([^"]*)">/.exec(html)![1]!;
    expect(desc.length).toBeGreaterThan(40);
    const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!)['@graph'] as Record<string, unknown>[];
    const types = graph.map((x) => x['@type']);
    expect(types).toContain('Organization');
    expect(types).toContain('WebSite');
    expect(graph.find((x) => x['@type'] === 'Organization')!['@id']).toBe('https://cyclechain.io/#organization');
    if (/(magic|pattern|glossary)\//.test(path)) {
      expect(types).toContain('BreadcrumbList');
      expect(types.some((x) => x === 'DefinedTerm' || x === 'DefinedTermSet')).toBe(true);
      // FAQPage only where a visible FAQ exists, and the dictionaries have none
      expect(types).not.toContain('FAQPage');
    }
  }
  // the identify tool and its data are on the patterns index
  const idx = await dictIndexPage('tr', 'pattern');
  expect(idx).toContain('id="idata"');
  expect(idx).toContain('cw-on-drop="identify#drop"');
  expect(JSON.parse(/<script type="application\/json" id="idata">(.*?)<\/script>/s.exec(idx)![1]!).sigs.length).toBe(d.magic.length);
});

test('format pages link to their signatures and terms, entries link back', async () => {
  const d = await dictionary();
  const png = FORMATS.find((f) => f.key === 'png')!;
  const html = await formatPage('en', png, d.sample('png').bytes);
  expect(html).toContain('href="../magic/89-50-4e-47/"');
  expect(html).toContain('href="../glossary/crc-32/"');
  const sig = await dictEntryPage('tr', d.get('magic', '89-50-4e-47')!, []);
  expect(sig).toContain('href="../../../tr/png/"');
  expect(sig).toContain('Gerçek dosyalarda');
  const term = await dictEntryPage('en', d.get('glossary', 'leb128')!, []);
  expect(term).toContain('data-demo="leb128"');
  expect(term).toContain('Unsigned LEB128: 624485');
});

test('llms.txt and the search index list the dictionaries', async () => {
  const d = await dictionary();
  for (const lang of LANGS) {
    const t = translator(lang);
    for (const s of SECTIONS) {
      const md = sectionLlms(lang, d, s);
      for (const e of d[s]) expect(md).toContain(entryTitle(e, t));
    }
    const idx = searchIndex(lang, d);
    const paths = new Set(idx.map((x) => x.p));
    for (const e of SECTIONS.flatMap((s) => d[s]) as Entry[]) expect(paths.has(entryPath(lang, e))).toBe(true);
    // the MCP server's search stays formats only
    expect(searchIndex(lang).length).toBe(FORMATS.length);
  }
});

const SITEMAP = 'dist/sitemap.xml';
test.skipIf(!(await Bun.file(SITEMAP).exists()))('the built sitemap lists every dictionary page with hreflang pairs', async () => {
  const xml = await Bun.file(SITEMAP).text();
  const d = await dictionary();
  for (const s of SECTIONS)
    for (const e of [{ slug: '' }, ...d[s].filter((x) => x.page)])
      for (const lang of LANGS) {
        const loc = `https://fileanatomy.com/${pathOf(lang, e.slug ? `${s}/${e.slug}` : s)}`;
        const row = xml.split('\n').find((l) => l.includes(`<loc>${loc}</loc>`));
        expect(row, loc).toBeDefined();
        expect(row).toContain('hreflang="x-default"');
        expect(row).toContain('hreflang="tr"');
      }
});

test('review fixes: identify tool, hex parser and decoders', async () => {
  const d = await dictionary();
  const data = identifyData(d, 'en');
  const sigs = (b: Uint8Array, whole = true) => identify(b, data, whole).filter((h) => h.kind === 'sig');
  // 00 00 01 00 is the integer 256 inside binaries, not an icon
  const elf = d.sample('elf').bytes;
  expect(sigs(elf).map((h) => h.name)).not.toContain('ICO');
  expect(sigs(parseHex('00 00 01 00 01 00 10 10'))).toMatchObject([{ name: 'ICO', at: 0, home: true }]);
  // the end-of-central-directory record of an ordinary ZIP is the pattern, not a second ZIP signature
  const zip = identify(d.sample('zip').bytes, data, true);
  expect(zip.filter((h) => h.kind === 'sig' && !h.home)).toEqual([]);
  expect(zip.some((h) => h.p.includes('zip-end-of-central-directory'))).toBe(true);
  // CA FE BA BE with a small count after it is a Mach-O universal binary, not a Java class
  expect(identify(parseHex('CA FE BA BE 00 00 00 02'), data, false).map((h) => h.name)).toEqual(['CAFEBABE']);
  expect(identify(parseHex('CA FE BA BE 00 00 00 34'), data, false).map((h) => h.name)).toContain('Java class');
  // unpadded 0x literals and single digits are one byte each
  expect([...parseHex('0x1,0x2,0x3')]).toEqual([1, 2, 3]);
  expect([...parseHex('1 2 3 4')]).toEqual([1, 2, 3, 4]);
  expect([...parseHex('\\x89\\x50')]).toEqual([0x89, 0x50]);
  expect([...parseHex('89504e47 0d0a')]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  expect(identify(parseHex('0x89,0x50,0x4e,0x47,0xd,0xa,0x1a,0xa'), data, false).map((h) => h.name)).toContain('PNG');
  // LEB128: past 10 bytes is too long, not unfinished; a 10-byte value above 64 bits is flagged
  expect(decode('leb128', '80 80 80 80 80 80 80 80 80 80 01', false)).toEqual(['Longer than 10 bytes: more than 64 bits.']);
  expect(decode('leb128', '80 80 80', true)).toEqual(['Bitmemiş: her byte’ın üst biti 1.']);
  expect(decode('leb128', 'FF FF FF FF FF FF FF FF FF 7F', false)[0]).toContain('Over 64 bits');
  expect(decode('leb128', 'FF FF FF FF FF FF FF FF FF 01', false)[0]).toBe('Unsigned LEB128: 18446744073709551615');
  // DOS date/time: impossible fields are not shown as a timestamp
  expect(decode('dosdate', 'FF FF FF FF', false)).toEqual(['Not a valid DOS date/time: a field is out of range.']);
  expect(decode('dosdate', '00 00 00 00', true)[0]).toContain('Geçerli bir DOS tarihi/saati değil');
});

test('review fixes: dictionary text', async () => {
  const d = await dictionary();
  // signature and term leads are full meta descriptions, and an all-dots ASCII preview is left out
  for (const lang of LANGS) {
    const t = translator(lang);
    for (const e of [...d.magic, ...d.glossary]) expect(firstSentence(e.lead(t)).length, `${lang} ${e.slug}`).toBeGreaterThanOrEqual(70);
  }
  expect(d.get('magic', '1f-8b')!.lead(en)).not.toContain('(“..”)');
  // the Blender entry describes the 17-byte header its own sample has
  const blend = d.get('magic', '42-4c-45-4e')!;
  expect(new TextDecoder().decode(d.sample('blend').bytes.subarray(0, 13))).toBe('BLENDER17-01v');
  expect(blend.more!(en)).toContain('BLENDER17-01v');
  expect(blend.more!(tr)).toContain('BLENDER17-01v');
  // DEFLATE: the first header bit is BFINAL; FLAC frames start FF F8 or FF F9
  for (const t of [en, tr]) {
    expect(d.get('glossary', 'deflate')!.lead(t)).toMatch(/last-block|son-blok/);
    expect(d.get('glossary', 'sync-word')!.lead(t)).toContain('FF F8 (');
    expect(d.get('glossary', 'sync-word')!.lead(t)).toMatch(/FF F9 \((variable|değişken)/);
    // an ADTS header with protection_absent 0 starts FF F0 or FF F8
    expect(d.get('glossary', 'sync-word')!.lead(t)).toMatch(/FF F0 (or|ya da) FF F8/);
  }
});

test('review fixes: llms.txt lists the blog and dictionaries as H2 links', async () => {
  const { siteLlms } = await import('../src/site/llms');
  const d = await dictionary();
  for (const lang of LANGS) {
    const md = siteLlms(lang, d);
    const ref = md.slice(md.indexOf('\n## '), md.indexOf('\n## ', md.indexOf('\n## ') + 1));
    expect(ref).toMatch(lang === 'tr' ? /^\n## Başvuru/ : /^\n## Reference/);
    for (const s of ['blog', ...SECTIONS]) expect(ref).toContain(`](https://fileanatomy.com/${lang === 'en' ? '' : lang + '/'}${s}/llms.txt)`);
  }
});

test('hex with an odd number of digits: parseHex keeps the bytes, oddHex and the decoders report the lost half byte', async () => {
  const { oddHex } = await import('../src/site/decode');
  expect([...parseHex('89504')]).toEqual([0x89, 0x50]);
  expect(oddHex('89504')).toBe(true);
  expect(oddHex('89 50 4')).toBe(false); // a lone separated digit is a whole byte
  expect(oddHex('0x895')).toBe(true);
  expect(oddHex('89 50 4E 47')).toBe(false);
  expect(decode('endian', '0102030', false).at(-1)).toBe('The last half byte (one hex digit) was ignored.');
  expect(decode('endian', '0102030', true).at(-1)).toBe('Son yarım byte (tek hex hanesi) yok sayıldı.');
  expect(decode('endian', '01 02', false)).not.toContain('The last half byte (one hex digit) was ignored.');
  // text decoders never read hex, so they never warn
  expect(decode('crc32', 'abc', false).join()).not.toContain('half byte');
});

test('every dictionary page has a meta description of 100 to 160 characters', async () => {
  for (const lang of LANGS) {
    const t = translator(lang);
    for (const e of await all()) {
      if (!e.page) continue;
      const n = [...firstSentence(e.lead(t))].length;
      expect(n, `${lang} ${e.section}/${e.slug}`).toBeLessThanOrEqual(160);
      expect(n, `${lang} ${e.section}/${e.slug}`).toBeGreaterThanOrEqual(100);
    }
  }
  // the NOP sled has no page yet (no sample holds a long 90 run), but its row text is ready for one
  const nop = (await dictionary()).get('pattern', 'nop-sled')!;
  for (const lang of LANGS) expect([...firstSentence(nop.lead(translator(lang)))].length).toBeGreaterThanOrEqual(100);
});

test('the thinnest glossary terms explain how they work in practice, in both languages', async () => {
  const d = await dictionary();
  for (const slug of ['adler-32', 'rva', 'load-command', 'dos-stub', 'import-table', 'overlay', 'marker', 'xref-table', 'entry-point', 'ebml', 'huffman-coding', 'bytecode', 'constant-pool', 'unix-timestamp', 'id3', 'dos-date-time', 'bom', 'flags', 'rich-header', 'segment', 'ifd', 'relocation']) {
    const e = d.glossary.find((x) => x.slug === slug)!;
    for (const lang of LANGS) {
      const t = translator(lang);
      expect(e.more?.(t).split(/\s+/).length ?? 0, `${lang} ${slug}`).toBeGreaterThanOrEqual(80);
      expect(moreTitle(e, t)).toBe(lang === 'tr' ? 'Pratikte' : 'In practice');
    }
  }
});

test('byte-by-byte tables hold the signature, match every sample that shows it and say the same in both languages', async () => {
  const d = await dictionary();
  for (const [slug, rows] of Object.entries(BYTES)) {
    const e = d.get('magic', slug)!;
    expect(e?.page, slug).toBe(true);
    expect(e.bytes).toBe(rows);
    // the fixed bytes, in order, open with the signature itself
    const fixed = rows.flatMap(([, hex]) => hex.split(' ')).filter((b) => b !== 'xx').join(' ');
    expect(fixed.startsWith(e.code), slug).toBe(true);
    let end = 0;
    for (const [o, hex, what] of rows) {
      expect(hex).toMatch(/^([0-9A-F]{2}|xx)( ([0-9A-F]{2}|xx))*$/);
      expect(o, `${slug} 0x${o.toString(16)}: rows overlap`).toBeGreaterThanOrEqual(end);
      const bytes = hex.split(' ');
      end = o + bytes.length;
      for (const h of e.hits)
        bytes.forEach((b, i) => {
          if (b !== 'xx') expect(h.s.bytes[o + i], `${slug} 0x${(o + i).toString(16)} in ${h.s.path}`).toBe(parseInt(b, 16));
        });
      expect(what(en).length).toBeGreaterThan(0);
      expect(what(tr)).not.toBe(what(en));
      // both languages quote the same example bytes
      const quoted = (s: string) => (s.match(/\b[0-9A-F]{2}(?: [0-9A-F]{2})+\b/g) ?? []).sort();
      expect(quoted(what(tr)), what(en)).toEqual(quoted(what(en)));
    }
    for (const lang of LANGS) {
      const html = await dictEntryPage(lang, e, []);
      expect(html.indexOf('id="bytes-h"')).toBeGreaterThan(html.indexOf('class="facts"'));
      expect(html.indexOf('id="bytes-h"')).toBeLessThan(html.indexOf('id="real-h"'));
      for (const h of bytesText(translator(lang)).head) expect(html).toContain(`<th scope="col">${h}</th>`);
      expect(html).not.toMatch(/@each|@end|undefined/);
      const md = entryMarkdown(d, e, lang, SITE);
      for (const [, hex, what] of rows) {
        expect(html).toContain(`<th scope="row">${hex}</th>`);
        expect(md).toContain(`| ${hex} | ${what(translator(lang))} |`);
      }
    }
  }
  // an entry without a table has no section
  expect(await dictEntryPage('en', d.get('magic', '66-4c-61-43')!, [])).not.toContain('id="bytes-h"');
});

test('glossary terms people search for have their own titles, the others keep the generic one', async () => {
  const d = await dictionary();
  const titles = (slug: string) => [en, tr].map((t) => entryTitle(d.get('glossary', slug)!, t));
  expect(titles('rva')).toEqual(['RVA (relative virtual address): convert it to a file offset', 'RVA (göreli sanal adres): dosya ofsetine nasıl çevrilir?']);
  expect(titles('varint')).toEqual(['Varint: decode a variable-length integer byte by byte', 'Varint nedir? Değişken uzunluklu tamsayıyı byte byte çözme']);
  expect(titles('ifd')).toEqual(['IFD (image file directory): read TIFF and Exif tags in hex', 'IFD nedir? TIFF ve Exif etiketlerini hex olarak okuma']);
  expect(titles('dos-date-time')).toEqual(['DOS date and time: decode ZIP and FAT timestamps from hex', 'DOS tarihi ve saati: ZIP ve FAT zaman damgasını çözme']);
  expect(titles('unix-timestamp')[0]).toBe('Unix timestamp format: decode hex bytes to a date');
  // short enough for a search result, and no two alike
  for (const t of [en, tr]) {
    const own = TERMS.filter((x) => x.title).map((x) => x.title!(t));
    for (const x of own) expect(x.length, x).toBeLessThanOrEqual(65);
    expect(new Set(own).size).toBe(own.length);
  }
  expect(titles('crc-32')[0]).toMatch(/^What is .*\? Binary format glossary$/);
  // their meta descriptions and the ones of the byte tables are whole sentences, not cut
  for (const e of [...['rva', 'varint', 'ifd', 'dos-date-time'].map((s) => d.get('glossary', s)!), ...Object.keys(BYTES).map((s) => d.get('magic', s)!)])
    for (const t of [en, tr]) expect(firstSentence(e.lead(t)), e.slug).not.toEndWith('…');
});
