// Plain-Markdown descriptions of the site and its formats, shared by llms.txt files and the MCP server.
import type { Lang } from '../core/i18n';
import { translator } from '../core/i18n';
import { CATEGORIES, FORMATS } from '../formats';
import type { Format } from '../formats';
import { faqFor } from '../formats/faq';
import type { Entry } from '../core/search';
import { pathOf, SITE } from './paths';
import { specOf } from './spec';
import type { Dict, Section } from './dict';
import { entryPath, entryTitle, firstSentence, sectionName, SECTIONS } from './dict';

/** One line per dictionary section for the site llms.txt. */
const SUMMARY: Record<Section, (t: (en: string, tr: string) => string) => string> = {
  magic: (t) => t('File signatures (magic numbers): the bytes, their offset and the formats that share them, each shown in a real sample file.', 'Dosya imzaları (sihirli sayılar): byte’lar, ofsetleri ve onları paylaşan formatlar; her biri gerçek bir örnek dosyada gösterilir.'),
  pattern: (t) => t('Known byte patterns that are not signatures (CAFEBABE, DEADBEEF, debug heap fills, byte order marks, padding) and a hex identify tool.', 'İmza olmayan bilinen byte desenleri (CAFEBABE, DEADBEEF, hata ayıklama heap dolguları, byte sırası işaretleri, dolgu) ve bir hex tanıma aracı.'),
  glossary: (t) => t('Glossary of binary format terms (endianness, LEB128, chunk, box, CRC-32, central directory…) with the formats and fields that use each.', 'İkili format terimleri sözlüğü (endianness, LEB128, blok, kutu, CRC-32, merkezi dizin…); her birini kullanan formatlar ve alanlarla.'),
};

/** A dictionary section as an llms.txt index: every entry with its one-line answer. */
export const sectionLlms = (lang: Lang, d: Dict, s: Section) => {
  const t = translator(lang);
  return `# ${sectionName(s, t)} · File Anatomy\n\n> ${SUMMARY[s](t)}\n\n` + d[s].map((e) => `- [${entryTitle(e, t)}](${SITE}${e.page ? entryPath(lang, e) + 'llms.txt' : entryPath(lang, e)}): ${firstSentence(e.lead(t))}`).join('\n') + '\n';
};
/** One format as Markdown: summary, extensions, what is mapped, FAQ. */
export const formatLlms = (lang: Lang, f: Format) => {
  const t = translator(lang);
  const faq = faqFor(f.key, t).map((x) => `### ${x.q}\n\n${x.a}`).join('\n\n');
  return `# ${f.name}\n\n> ${f.summary(t)}\n\n- ${t('Extensions', 'Uzantılar')}: ${f.exts.map((e) => '.' + e).join(', ')}\n- MIME: ${f.mime}\n- ${t('Interactive byte map', 'Etkileşimli byte haritası')}: ${SITE}${pathOf(lang, f.key)}\n- ${t('Sample file', 'Örnek dosya')}: ${SITE}samples/${f.sample}\n- ${t('ImHex pattern', 'ImHex pattern')}: ${SITE}samples/${f.key}/${f.key}.hexpat\n- Kaitai Struct: ${SITE}samples/${f.key}/${f.key}.ksy\n\n## ${t('What File Anatomy maps (English)', 'File Anatomy neleri haritalar (İngilizce)')}\n\n${specOf(f.name)}\n\n## ${t('Frequently asked questions', 'Sık sorulan sorular')}\n\n${faq}\n`;
};
/** The whole site as an llms.txt index. */
export const siteLlms = (lang: Lang, d?: Dict) => {
  const t = translator(lang);
  const cats = CATEGORIES.map((c) => `## ${c.name(t)}\n\n${c.summary(t)}\n\n` + FORMATS.filter((f) => f.category === c.key)
    .map((f) => `- [${f.name}](${SITE}${pathOf(lang, f.key)}llms.txt): ${f.summary(t)} (${f.exts.map((e) => '.' + e).join(', ')})`).join('\n')).join('\n\n');
  return `# File Anatomy\n\n> ${t('Every byte of a file format, visualised and explained. Open a file and see which named field each byte belongs to: offset, size, decoded value and meaning. Parsing runs in the browser; files never leave the device.', 'Dosya formatlarının her byte’ı, görsel ve açıklamalı. Bir dosya açın, her byte’ın hangi alana ait olduğunu görün: ofset, boyut, çözülmüş değer ve anlam. Ayrıştırma tarayıcıda çalışır; dosyalar cihazdan çıkmaz.')}\n\n${t('Built by CycleChain', 'Geliştiren: CycleChain')}: https://cyclechain.io\n${t('Source code (Apache-2.0)', 'Kaynak kodu (Apache-2.0)')}: https://github.com/CycleChain/fileanatomy\n\n## ${t('Reference', 'Başvuru')}\n\n- [${t('Full reference in one file', 'Tüm başvuru tek dosyada')}](${SITE}${pathOf(lang)}llms-full.txt)\n- [Blog](${SITE}${pathOf(lang, 'blog')}llms.txt): ${t('posts on file formats, with real bytes', 'dosya formatları üzerine yazılar, gerçek byte’larla')}\n${d ? SECTIONS.map((x) => `- [${sectionName(x, t)}](${SITE}${pathOf(lang, x)}llms.txt): ${d[x].length} ${t('entries', 'kayıt')}. ${SUMMARY[x](t)}\n`).join('') : ''}- [${t('Compare two files', 'İki dosyayı karşılaştır')}](${SITE}${pathOf(lang, 'compare')})\n\n${cats}\n`;
};

/** The search index: one entry per format, in the page language, then the dictionary entries when `d` is given. */
export const searchIndex = (lang: Lang, d?: Dict): Entry[] => {
  const t = translator(lang);
  const formats = FORMATS.map((f) => ({
    k: f.key, n: f.name, e: f.exts, m: f.mime, c: CATEGORIES.find((c) => c.key === f.category)!.name(t), s: f.summary(t), p: pathOf(lang, f.key),
  }));
  if (!d) return formats;
  const dict = SECTIONS.flatMap((s) => d[s].map((e) => ({
    k: `${s}/${e.slug}`, n: e.code ? `${e.name(t)} · ${e.code}` : e.name(t), e: [], m: (e.also?.join(' ') ?? '').toLowerCase(), c: sectionName(s, t), s: firstSentence(e.lead(t)), p: entryPath(lang, e),
  })));
  return [...formats, ...dict];
};
