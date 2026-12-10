// Open Graph cards: an Edge template rendered to HTML, laid out by satori and rasterised by resvg.
import { Resvg } from '@resvg/resvg-js';
import { Edge } from 'edge.js';
import satori from 'satori';
import type { Kind, Model } from '../core/model';

const FONTS = 'node_modules/geist/dist/fonts';
const font = (path: string) => Bun.file(`${FONTS}/${path}`).arrayBuffer();
const fonts = Promise.all([
  font('geist-sans/Geist-Regular.ttf').then((data) => ({ name: 'Geist', data, weight: 400 as const })),
  font('geist-sans/Geist-Bold.ttf').then((data) => ({ name: 'Geist', data, weight: 700 as const })),
  font('geist-mono/GeistMono-Regular.ttf').then((data) => ({ name: 'Geist Mono', data, weight: 400 as const })),
]);
const icon = Bun.file('src/site/icons/icon-180.png')
  .arrayBuffer()
  .then((b) => 'data:image/png;base64,' + Buffer.from(b).toString('base64'));

const COLOUR: Record<Kind, string> = { sig: '#d6336c', hdr: '#2f6bff', len: '#8a4dff', dat: '#80858d', chk: '#13a36b', str: '#0096a6', gap: '#30333a' };

const edge = Edge.create();
edge.mount(new URL('./views', import.meta.url));

interface Node {
  type: string;
  props: { style?: Record<string, string>; children?: (Node | string)[]; [k: string]: unknown };
}

const camel = (k: string) => k.trim().replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const unescape = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Our own og.edge output to satori's element tree. shortcut: handles only plain tags, quoted attributes and text, enough for that template. */
export function toNode(markup: string): Node {
  const root: Node = { type: 'root', props: { children: [] } };
  const stack = [root];
  for (const [, close, tag, attrs, self, text] of markup.matchAll(/<(\/)?([a-z]+)([^>]*?)(\/)?>|([^<]+)/g)) {
    const top = stack.at(-1)!;
    if (text !== undefined) {
      if (text.trim()) top.props.children!.push(unescape(text.trim().replace(/\s+/g, ' ')));
    } else if (close) {
      stack.pop();
    } else {
      const props: Node['props'] = { children: [] };
      for (const [, k, v] of attrs!.matchAll(/([a-z-]+)="([^"]*)"/g)) {
        if (k === 'style') props.style = Object.fromEntries(unescape(v!).split(';').filter((d) => d.includes(':')).map((d) => [camel(d.slice(0, d.indexOf(':'))), d.slice(d.indexOf(':') + 1).trim()]));
        else props[k!] = /^\d+$/.test(v!) ? Number(v) : unescape(v!);
      }
      const node = { type: tag!, props };
      top.props.children!.push(node);
      if (!self && tag !== 'img') stack.push(node);
    }
  }
  return root.props.children![0] as Node;
}

export interface Card {
  title: string;
  text: string;
  kicker?: string;
  foot: string;
  /** The parsed sample; its first fields become the strip along the bottom. */
  model?: Model | null;
}

/** First fields of a file as coloured blocks, widths by log size so headers stay visible. */
function blocks(m: Model | null | undefined) {
  if (!m) return [...'sighdrlendatchkstrhdrdatlenchkdatstr'.matchAll(/.../g)].map(([k], i) => ({ w: 1 + (i % 3), c: COLOUR[k as Kind], on: i === 1 }));
  return m.fields.slice(0, 36).map((f, i) => ({ w: Math.round(10 * Math.log2(f.n + 1)) || 1, c: COLOUR[f.k], on: i === 1 }));
}

export async function ogImage(card: Card): Promise<Uint8Array> {
  const markup = await edge.render('og', { ...card, kicker: card.kicker ?? '', icon: await icon, blocks: blocks(card.model) });
  const svg = await satori(toNode(markup) as Parameters<typeof satori>[0], { width: 1200, height: 630, fonts: await fonts });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}
