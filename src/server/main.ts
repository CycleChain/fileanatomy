// Production server: the static site from dist/ plus the MCP endpoint at /mcp.
import { resolve, sep } from 'node:path';
import pkg from '../../package.json';
import { handle, MAX_BYTES } from './mcp';
import { fileReport, readReport, REPORT_MAX_FILE } from './report';

const ROOT = resolve('dist');
const port = Number(process.env.PORT ?? 4173);
/** Behind a reverse proxy, trust its X-Forwarded-For for the client address. */
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const LIMIT = 30; // MCP requests per address per window
const WINDOW = 60_000;

const hits = new Map<string, number>();
setInterval(() => hits.clear(), WINDOW).unref();
const REPORTS = 5; // format requests per address per hour
const reports = new Map<string, number>();
const ALL_REPORTS = 30; // from everyone together, per hour
let allReports = 0;
setInterval(() => {
  reports.clear();
  allReports = 0;
}, 3_600_000).unref();
const MCP_BODY = Math.ceil(MAX_BYTES / 3) * 4 + 64 * 1024;
const REPORT_ENV = {
  token: process.env.GITHUB_TOKEN,
  repo: process.env.REPORT_REPO ?? 'CycleChain/fileanatomy',
  branch: process.env.REPORT_BRANCH ?? 'format-samples',
};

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
  const size = req.headers.get('content-length');
  // the server accepts larger bodies for /report, so /mcp needs a declared, small one
  if (size === null) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Content-Length required' } }, 411);
  if (Number(size) > MCP_BODY) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413);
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

/** The page's own origin: the Host header, or the proxy's X-Forwarded-Host behind one. */
function sameSite(origin: string, req: Request) {
  try {
    const host = new URL(origin).host;
    return host === req.headers.get('host') || (TRUST_PROXY && host === req.headers.get('x-forwarded-host'));
  } catch {
    return false; // "null" and other opaque origins
  }
}

/** POST /report: a format request from the page, filed as a GitHub issue. Same origin only. */
async function report(req: Request, ip: string): Promise<Response> {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } });
  const origin = req.headers.get('origin');
  if (origin && !sameSite(origin, req)) return Response.json({ error: 'Cross-origin request' }, { status: 403 });
  if (!REPORT_ENV.token) return Response.json({ error: 'Reports are not configured' }, { status: 503 });
  const n = (reports.get(ip) ?? 0) + 1;
  reports.set(ip, n);
  if (n > REPORTS || ++allReports > ALL_REPORTS) return Response.json({ error: 'Too many reports; try again in an hour' }, { status: 429, headers: { 'retry-after': '3600' } });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: 'Bad form' }, { status: 400 });
  }
  const r = readReport(form);
  if (typeof r === 'string') return Response.json({ error: r }, { status: 400 });
  try {
    return Response.json({ url: await fileReport(REPORT_ENV, r) });
  } catch (e) {
    console.error('report:', e);
    return Response.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 502 });
  }
}

const server = Bun.serve({
  port,
  maxRequestBodySize: Math.max(MCP_BODY, REPORT_MAX_FILE + 64 * 1024),
  async fetch(req, srv) {
    const url = new URL(req.url);
    const ip = () => (TRUST_PROXY && req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()) || srv.requestIP(req)?.address || 'unknown';
    if (url.pathname === '/mcp') return mcp(req, ip());
    if (url.pathname === '/report') return report(req, ip());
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
