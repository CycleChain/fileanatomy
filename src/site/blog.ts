// Blog posts: content/blog/<slug>/<lang>.md, a small front matter block and Markdown. Raw HTML passes
// through, so a post can carry CycleWire markup (cw-action, cw-on-*) for interactive parts; code
// blocks are highlighted at build time like the format definitions.
import { createHighlighter } from 'shiki';
import { LANGS } from '../core/i18n';
import type { Lang } from '../core/i18n';

export interface Post {
  slug: string;
  lang: Lang;
  title: string;
  description: string;
  /** ISO dates, YYYY-MM-DD. */
  date: string;
  updated: string;
  tags: string[];
  /** Format keys the post is about; linked under the post. */
  formats: string[];
  html: string;
  /** The Markdown body, served to language models as-is. */
  md: string;
  words: number;
  toc: { id: string; text: string }[];
}

const DIR = 'content/blog';
const CODE_LANGS = ['bash', 'ts', 'js', 'python', 'yaml', 'cpp', 'json'];
let highlighter: ReturnType<typeof createHighlighter> | null = null;
const hl = () => (highlighter ??= createHighlighter({ themes: ['github-light', 'github-dark'], langs: CODE_LANGS }));

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** "key: value" lines between --- fences; lists are comma separated. */
function frontMatter(src: string): [Record<string, string>, string] {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(src);
  if (!m) throw new Error('missing front matter');
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return [meta, src.slice(m[0].length)];
}

async function render(md: string): Promise<[string, Post['toc']]> {
  let html = Bun.markdown.html(md, {});
  const h = await hl();
  const blocks = [...html.matchAll(/<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>/g)];
  for (const [whole, lang, body] of blocks) {
    const code = unescape(body!).replace(/\n$/, '');
    const out = h.codeToHtml(code, { lang: lang && CODE_LANGS.includes(lang) ? lang : 'text', themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false });
    html = html.replace(whole, `<div class="code pc">${out}</div>`);
  }
  const toc: Post['toc'] = [];
  html = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner: string) => {
    const id = slugify(inner);
    toc.push({ id, text: unescape(inner.replace(/<[^>]+>/g, '')) });
    return `<h2 id="${id}"><a href="#${id}">${inner}</a></h2>`;
  });
  return [html, toc];
}

/** The visible FAQ at the end of a post ("## Frequently asked questions" with "### question" headings),
 * as plain-text question/answer pairs read from the rendered HTML; empty when the post has none. */
export function postFaq(p: Post): { q: string; a: string }[] {
  const h = p.toc.find((x) => /^(Frequently asked questions|Sık sorulan sorular)$/.test(x.text));
  if (!h) return [];
  const text = (s: string) => unescape(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const faq = p.html.slice(p.html.indexOf(`<h2 id="${h.id}">`)).replace(/^<h2[\s\S]*?<\/h2>/, '').split(/<h2[\s>]/)[0]!;
  return [...faq.matchAll(/<h3>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3>|$)/g)].map(([, q, a]) => ({ q: text(q!), a: text(a!) })).filter((x) => x.q && x.a);
}

/** Every post in every language, newest first. A post must exist in all languages so hreflang pairs resolve. */
export async function loadPosts(): Promise<Post[]> {
  const out: Post[] = [];
  const slugs = new Set<string>();
  for await (const f of new Bun.Glob('*/*.md').scan({ cwd: DIR })) slugs.add(f.split('/')[0]!);
  for (const slug of slugs) {
    for (const lang of LANGS) {
      const file = Bun.file(`${DIR}/${slug}/${lang}.md`);
      if (!(await file.exists())) throw new Error(`blog: ${slug} has no ${lang}.md`);
      const [meta, md] = frontMatter(await file.text());
      for (const k of ['title', 'description', 'date']) if (!meta[k]) throw new Error(`blog: ${slug}/${lang}.md needs ${k}`);
      if (meta.title!.length > 60) throw new Error(`blog: ${slug}/${lang}.md title is ${meta.title!.length} characters; search results show about 60`);
      if (!/^\d{4}-\d\d-\d\d$/.test(meta.date!)) throw new Error(`blog: ${slug}/${lang}.md date must be YYYY-MM-DD`);
      const [html, toc] = await render(md);
      const list = (k: string) => (meta[k] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      out.push({
        slug, lang, title: meta.title!, description: meta.description!, date: meta.date!, updated: meta.updated || meta.date!,
        tags: list('tags'), formats: list('formats'), html, md, words: md.split(/\s+/).filter(Boolean).length, toc,
      });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}
