// Plain-Markdown descriptions of the site and its formats, shared by llms.txt files and the MCP server.
import type { Lang } from '../core/i18n';
import { translator } from '../core/i18n';
import { CATEGORIES, FORMATS } from '../formats';
import type { Format } from '../formats';
import { faqFor } from '../formats/faq';
import type { Entry } from '../core/search';
import { pathOf, SITE } from './paths';
import { specOf } from './spec';
/** One format as Markdown: summary, extensions, what is mapped, FAQ. */
export const formatLlms = (lang: Lang, f: Format) => {
  const t = translator(lang);
  const faq = faqFor(f.key, t).map((x) => `### ${x.q}\n\n${x.a}`).join('\n\n');
  return `# ${f.name}\n\n> ${f.summary(t)}\n\n- ${t('Extensions', 'Uzantılar')}: ${f.exts.map((e) => '.' + e).join(', ')}\n- MIME: ${f.mime}\n- ${t('Interactive byte map', 'Etkileşimli byte haritası')}: ${SITE}${pathOf(lang, f.key)}\n- ${t('Sample file', 'Örnek dosya')}: ${SITE}samples/${f.sample}\n- ${t('ImHex pattern', 'ImHex pattern')}: ${SITE}samples/${f.key}/${f.key}.hexpat\n- Kaitai Struct: ${SITE}samples/${f.key}/${f.key}.ksy\n\n## ${t('What File Anatomy maps (English)', 'File Anatomy neleri haritalar (İngilizce)')}\n\n${specOf(f.name)}\n\n## ${t('Frequently asked questions', 'Sık sorulan sorular')}\n\n${faq}\n`;
};
/** The whole site as an llms.txt index. */
export const siteLlms = (lang: Lang) => {
  const t = translator(lang);
  const cats = CATEGORIES.map((c) => `## ${c.name(t)}\n\n${c.summary(t)}\n\n` + FORMATS.filter((f) => f.category === c.key)
    .map((f) => `- [${f.name}](${SITE}${pathOf(lang, f.key)}llms.txt): ${f.summary(t)} (${f.exts.map((e) => '.' + e).join(', ')})`).join('\n')).join('\n\n');
  return `# File Anatomy\n\n> ${t('Every byte of a file format, visualised and explained. Open a file and see which named field each byte belongs to: offset, size, decoded value and meaning. Parsing runs in the browser; files never leave the device.', 'Dosya formatlarının her byte’ı, görsel ve açıklamalı. Bir dosya açın, her byte’ın hangi alana ait olduğunu görün: ofset, boyut, çözülmüş değer ve anlam. Ayrıştırma tarayıcıda çalışır; dosyalar cihazdan çıkmaz.')}\n\n${t('Built by CycleChain', 'Geliştiren: CycleChain')}: https://cyclechain.io\n${t('Source code (Apache-2.0)', 'Kaynak kodu (Apache-2.0)')}: https://github.com/CycleChain/fileanatomy\n${t('Full reference in one file', 'Tüm başvuru tek dosyada')}: ${SITE}${pathOf(lang)}llms-full.txt\nBlog: ${SITE}${pathOf(lang, 'blog')}llms.txt\n${t('Compare two files', 'İki dosyayı karşılaştır')}: ${SITE}${pathOf(lang, 'compare')}\n\n${cats}\n`;
};

/** The search index: one entry per format, in the page language. */
export const searchIndex = (lang: Lang): Entry[] => {
  const t = translator(lang);
  return FORMATS.map((f) => ({
    k: f.key, n: f.name, e: f.exts, m: f.mime, c: CATEGORIES.find((c) => c.key === f.category)!.name(t), s: f.summary(t), p: pathOf(lang, f.key),
  }));
};
