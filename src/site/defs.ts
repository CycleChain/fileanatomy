// The ImHex pattern and Kaitai Struct spec kept next to each sample, highlighted at build time
// (no highlighter ships to the browser). Colours follow the page's light/dark scheme.
import { createHighlighter } from 'shiki';
import type { Format } from '../formats';

export interface Definition {
  id: 'hexpat' | 'ksy';
  title: string;
  file: string; // path under samples/
  html: string;
}

const KINDS = [
  // the pattern language reads like C++; that grammar colours it well
  { id: 'hexpat', title: 'ImHex pattern', lang: 'cpp' },
  { id: 'ksy', title: 'Kaitai Struct', lang: 'yaml' },
] as const;

let highlighter: ReturnType<typeof createHighlighter> | null = null;
const hl = () => (highlighter ??= createHighlighter({ themes: ['github-light', 'github-dark'], langs: ['cpp', 'yaml'] }));

/** The definitions that exist for a format, in display order. */
export async function definitions(f: Format): Promise<Definition[]> {
  const out: Definition[] = [];
  for (const k of KINDS) {
    const file = `${f.key}/${f.key}.${k.id}`;
    const src = Bun.file(`samples/${file}`);
    if (!(await src.exists())) continue;
    const code = (await src.text()).trimEnd();
    const html = (await hl()).codeToHtml(code, { lang: k.lang, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false });
    out.push({ id: k.id, title: k.title, file, html });
  }
  return out;
}
