// Production server: the static site from dist/ plus the MCP endpoint at /mcp.
import { resolve, sep } from 'node:path';
import pkg from '../../package.json';
import { handle, MAX_BYTES } from './mcp';

const ROOT = resolve('dist');
const port = Number(process.env.PORT ?? 4173);
/** Behind a reverse proxy, trust its X-Forwarded-For for the client address. */
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const LIMIT = 30; // MCP requests per address per window
const WINDOW = 60_000;

const hits = new Map<string, number>();
setInterval(() => hits.clear(), WINDOW).unref();

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, mcp-protocol-version',
};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...CORS, ...headers } });

async function mcp(req: Request, ip: string): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response('Use POST', { status: 405, headers: { ...CORS, allow: 'POST, OPTIONS' } });
  const n = (hits.get(ip) ?? 0) + 1;
  hits.set(ip, n);
  if (n > LIMIT) return json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: `Rate limit: ${LIMIT} requests a minute` } }, 429, { 'retry-after': '60' });
  let msg: unknown;
  try {
    msg = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  if (Array.isArray(msg)) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batches are not supported' } }, 400);
  const out = handle(msg as Parameters<typeof handle>[0], pkg.version);
  return out ? json(out) : new Response(null, { status: 202, headers: CORS });
}

const server = Bun.serve({
  port,
  maxRequestBodySize: Math.ceil(MAX_BYTES / 3) * 4 + 64 * 1024,
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === '/mcp') {
      const ip = (TRUST_PROXY && req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()) || srv.requestIP(req)?.address || 'unknown';
      return mcp(req, ip);
    }
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(ROOT, '.' + path);
    if (!file.startsWith(ROOT + sep)) return new Response('Forbidden', { status: 403 });
    const f = Bun.file(file);
    if (await f.exists()) return new Response(f);
    const dir = Bun.file(file + '/index.html'); // /png → /png/
    if (await dir.exists()) return Response.redirect(url.pathname + '/' + url.search, 301);
    return new Response('Not found', { status: 404 });
  },
});
console.log(`http://localhost:${server.port}/ (MCP at /mcp)`);
