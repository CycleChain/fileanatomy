// Plain-Markdown descriptions of the site and its formats, shared by llms.txt files and the MCP server.
import type { Lang } from '../core/i18n';
import { translator } from '../core/i18n';
import { CATEGORIES, FORMATS } from '../formats';
import type { Format } from '../formats';
import { faqFor } from '../formats/faq';
import type { Entry } from '../core/search';
import { pathOf, SITE } from './page';
// SPEC.md is bundled as text so the MCP server needs no file system access.
import spec from '../../SPEC.md' with { type: 'text' };
/** The SPEC.md section of one format, without its heading. */
export const specOf = (name: string) => {
  const start = spec.indexOf(`### ${name}\n`);
  if (start < 0) return '';
  const rest = spec.slice(start).split('\n');
  const end = rest.findIndex((line, i) => i > 0 && /^##/.test(line));
  return rest.slice(1, end < 0 ? undefined : end).join('\n').trim();
};
/** One format as Markdown: summary, extensions, what is mapped, FAQ. */
export const formatLlms = (lang: Lang, f: Format) => {
  const t = translator(lang);
  const faq = faqFor(f.key, t).map((x) => `### ${x.q}\n\n${x.a}`).join('\n\n');
  return `# ${f.name}\n\n> ${f.summary(t)}\n\n- ${t('Extensions', 'Uzantılar')}: ${f.exts.map((e) => '.' + e).join(', ')}\n- MIME: ${f.mime}\n- ${t('Interactive byte map', 'Etkileşimli byte haritası')}: ${SITE}${pathOf(lang, f.key)}\n- ${t('Sample file', 'Örnek dosya')}: ${SITE}samples/${f.sample}\n\n## ${t('What File Anatomy maps (English)', 'File Anatomy neleri haritalar (İngilizce)')}\n\n${specOf(f.name)}\n\n## ${t('Frequently asked questions', 'Sık sorulan sorular')}\n\n${faq}\n`;
};
/** The whole site as an llms.txt index. */
export const siteLlms = (lang: Lang) => {
  const t = translator(lang);
  const cats = CATEGORIES.map((c) => `## ${c.name(t)}\n\n${c.summary(t)}\n\n` + FORMATS.filter((f) => f.category === c.key)
    .map((f) => `- [${f.name}](${SITE}${pathOf(lang, f.key)}llms.txt): ${f.summary(t)} (${f.exts.map((e) => '.' + e).join(', ')})`).join('\n')).join('\n\n');
  return `# File Anatomy\n\n> ${t('Every byte of a file format, visualised and explained. Open a file and see which named field each byte belongs to: offset, size, decoded value and meaning. Parsing runs in the browser; files never leave the device.', 'Dosya formatlarının her byte’ı, görsel ve açıklamalı. Bir dosya açın, her byte’ın hangi alana ait olduğunu görün: ofset, boyut, çözülmüş değer ve anlam. Ayrıştırma tarayıcıda çalışır; dosyalar cihazdan çıkmaz.')}\n\n${t('Open source (Apache-2.0) by CycleChain', 'Açık kaynak (Apache-2.0), CycleChain')}: https://github.com/CycleChain/fileanatomy\n${t('Full reference in one file', 'Tüm başvuru tek dosyada')}: ${SITE}${pathOf(lang)}llms-full.txt\n\n${cats}\n`;
};

/** The search index: one entry per format, in the page language. */
export const searchIndex = (lang: Lang): Entry[] => {
  const t = translator(lang);
  return FORMATS.map((f) => ({
    k: f.key, n: f.name, e: f.exts, m: f.mime, c: CATEGORIES.find((c) => c.key === f.category)!.name(t), s: f.summary(t), p: pathOf(lang, f.key),
  }));
};
