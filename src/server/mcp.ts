// A stateless MCP server (Streamable HTTP, JSON responses) over the same format registry the site uses.
import { rank } from '../core/search';
import { LANGS } from '../core/i18n';
import type { Lang } from '../core/i18n';
import { FORMATS, parse } from '../formats';
import { formatLlms, searchIndex } from '../site/llms';
import { pathOf, SITE } from '../site/paths';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** Largest file parse_bytes accepts, after base64 decoding. */
export const MAX_BYTES = 1024 * 1024;
const MAX_LISTED = 300;

const lang = (v: unknown): Lang => (LANGS.includes(v as Lang) ? (v as Lang) : 'en');
const str = (v: unknown, name: string) => {
  if (typeof v !== 'string' || !v.trim()) throw new RangeError(`"${name}" must be a non-empty string`);
  return v;
};
const search = (q: string, l: Lang) => rank(searchIndex(l), q).map((x) => FORMATS.find((f) => f.key === x.k)!);
const LANG_ARG = { type: 'string', enum: [...LANGS], description: 'Answer language: en (default) or tr.' };

const TOOLS = [
  {
    name: 'search_formats',
    title: 'Search file formats',
    description: 'Find file formats File Anatomy maps, by name, extension (".png", "dll") or MIME type. Returns keys for get_format.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, lang: LANG_ARG }, required: ['query'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_format',
    title: 'Describe a file format',
    description: 'A format\'s summary, extensions, MIME type, the structures File Anatomy maps with their limits, and an FAQ. Use a key from search_formats (e.g. png, zip, elf, pe, sqlite).',
    inputSchema: { type: 'object', properties: { format: { type: 'string' }, lang: LANG_ARG }, required: ['format'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'parse_bytes',
    title: 'Map the bytes of a file',
    description: `Detect a file's format and list its fields (offset, size, name, decoded value) from base64 bytes, up to ${MAX_BYTES / 1024} KB. Send the first part of a larger file to see its headers.`,
    inputSchema: {
      type: 'object',
      properties: {
        base64: { type: 'string', description: 'File bytes, base64-encoded.' },
        lang: LANG_ARG,
        max_fields: { type: 'integer', minimum: 1, maximum: MAX_LISTED, description: `Fields to list, default 100, at most ${MAX_LISTED}.` },
      },
      required: ['base64'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

function call(name: string, a: Record<string, unknown>): string {
  const l = lang(a.lang);
  if (name === 'search_formats') {
    const hits = search(str(a.query, 'query'), l);
    return hits.length
      ? hits.map((f) => `- ${f.key}: ${f.name} (${f.exts.map((e) => '.' + e).join(', ')}; ${f.mime}) ${SITE}${pathOf(l, f.key)}`).join('\n')
      : 'No format matches. File Anatomy maps: ' + FORMATS.map((f) => f.key).join(', ');
  }
  if (name === 'get_format') {
    const key = str(a.format, 'format').toLowerCase().replace(/^\./, '');
    const f = FORMATS.find((x) => x.key === key) ?? search(key, l)[0];
    if (!f) throw new RangeError(`Unknown format "${key}". Known: ${FORMATS.map((x) => x.key).join(', ')}`);
    return formatLlms(l, f);
  }
  if (name === 'parse_bytes') {
    const b64 = str(a.base64, 'base64').replace(/\s+/g, '');
    if (b64.length > Math.ceil(MAX_BYTES / 3) * 4) throw new RangeError(`File too large: send at most ${MAX_BYTES} bytes`);
    const bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    const max = Math.min(MAX_LISTED, Math.max(1, Number(a.max_fields) || 100));
    const m = parse(bytes, l);
    const rows = m.fields.slice(0, max).map((f) => `0x${f.o.toString(16).padStart(6, '0')} ${String(f.n).padStart(7)}  ${f.name}${f.val ? ' = ' + f.val.slice(0, 160) : ''}`);
    return [
      `Format: ${m.fmt}${m.err ? `\nNote: ${m.err}` : ''}`,
      `Size: ${bytes.length} bytes, ${m.fields.length} fields${m.fields.length > max ? ` (first ${max} listed)` : ''}`,
      'offset     size  field',
      ...rows,
    ].join('\n');
  }
  throw new RangeError(`Unknown tool "${name}"`);
}

interface Rpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** Answers one JSON-RPC message; null for notifications. */
export function handle(msg: Rpc, version: string): object | null {
  const ok = (result: object) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request');
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '');
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'fileanatomy', title: 'File Anatomy', version, websiteUrl: SITE },
        instructions: 'File Anatomy maps every byte of common file formats to named fields. Use search_formats to find a format, get_format for its structure and FAQ, parse_bytes to map a small file.',
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool "${name}"`);
      try {
        return ok({ content: [{ type: 'text', text: call(name, (msg.params?.arguments ?? {}) as Record<string, unknown>) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
