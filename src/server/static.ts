// The built site, read into memory once at start: requests are served from RAM with an ETag and a
// gzip copy for text. A deploy restarts the server, which reloads everything.
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

export interface Entry {
  body: Uint8Array<ArrayBuffer>;
  gz: Uint8Array<ArrayBuffer> | null;
  type: string;
  etag: string;
  cache: string;
  /** Markdown for AI agents, samples and their .ksy/.hexpat specs are not search results: sent with X-Robots-Tag: noindex. */
  noindex: boolean;
}

const TEXT = /^(text\/|application\/(javascript|json|xml|wasm|manifest\+json))|\+xml|svg/;
/** Bundler output names carry a content hash, e.g. main-04d0kme2.js: those never change. */
const HASHED = /^assets\/[\w-]+-[a-z0-9]{8}\.\w+$/;
const NOINDEX = /(^|\/)(llms(-full)?\.txt|index\.md)$|^samples\//;

/** Cache-Control for a path: hashed files for a year; the worker always fresh; the rest revalidated
 * by browsers and kept `edge` seconds by Cloudflare (purged on deploy). */
export function cacheFor(path: string, edge: number) {
  if (HASHED.test(path)) return 'public, max-age=31536000, immutable';
  if (path === 'sw.js' || path.endsWith('.webmanifest')) return 'no-cache';
  return `public, max-age=0, must-revalidate, s-maxage=${edge}`;
}

export async function loadSite(root: string, edge: number) {
  const files = new Map<string, Entry>();
  for (const name of await readdir(root, { recursive: true })) {
    const full = join(root, name);
    const f = Bun.file(full);
    if ((await f.stat()).isDirectory()) continue;
    const path = relative(root, full).split('\\').join('/');
    const body = new Uint8Array(await f.arrayBuffer());
    // Bun gives text/markdown no charset, so browsers misread Turkish letters
    const type = /^text\/(markdown|plain)$/.test(f.type) ? f.type + ';charset=utf-8' : f.type;
    const gz = TEXT.test(type) && body.length > 1024 ? (Bun.gzipSync(body, { level: 9 }) as Uint8Array<ArrayBuffer>) : null;
    files.set(path, {
      body,
      gz: gz && gz.length < body.length ? gz : null,
      type,
      etag: `"${Bun.hash(body).toString(36)}"`,
      cache: cacheFor(path, edge),
      noindex: NOINDEX.test(path),
    });
  }
  return files;
}

/** A GET/HEAD response for a cached file, honouring If-None-Match and Accept-Encoding. */
export function serve(e: Entry, req: Request) {
  const headers: Record<string, string> = { 'content-type': e.type, etag: e.etag, 'cache-control': e.cache, vary: 'accept-encoding' };
  if (e.noindex) headers['x-robots-tag'] = 'noindex';
  const inm = req.headers.get('if-none-match');
  // weak comparison (RFC 9110): Cloudflare turns the tag into W/"…" when it re-compresses
  if (inm && (inm.trim() === '*' || inm.split(',').some((x) => x.trim().replace(/^W\//, '') === e.etag))) return new Response(null, { status: 304, headers });
  const gzip = e.gz && /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '');
  if (gzip) headers['content-encoding'] = 'gzip';
  const body = gzip ? e.gz! : e.body;
  headers['content-length'] = String(body.length);
  return new Response(req.method === 'HEAD' ? null : body, { headers });
}
