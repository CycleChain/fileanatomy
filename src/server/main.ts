// Production server: the static site from dist/ plus the MCP endpoint at /mcp.
import { resolve } from 'node:path';
import pkg from '../../package.json';
import { handle, MAX_BYTES } from './mcp';
import { fileReport, readReport, REPORT_MAX_FILE } from './report';
import { rowIds, rowRedirect } from './rows';
import { loadSite, serve } from './static';

const ROOT = resolve('dist');
/** Seconds Cloudflare may keep pages and other unhashed files; deploys purge it. */
const EDGE_TTL = Number(process.env.EDGE_TTL ?? 600);
const SITE_FILES = await loadSite(ROOT, EDGE_TTL);
const ROWS = rowIds(SITE_FILES);
/** Samples used to sit at samples/<file>; they moved to samples/<format>/<file>, so old links redirect. */
const OLD_SAMPLES = new Map([...SITE_FILES.keys()].filter((k) => /^samples\/[^/]+\/[^/]+$/.test(k)).map((k) => ['samples/' + k.split('/')[2], k]));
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
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    let path: string;
    try {
      path = decodeURIComponent(url.pathname).slice(1);
    } catch {
      return new Response('Bad path', { status: 400 });
    }
    // /png/index.html and /png/ are one page: keep only the clean URL
    if (path === 'index.html' || path.endsWith('/index.html')) return Response.redirect('/' + path.slice(0, -10) + url.search, 301);
    const hit = SITE_FILES.get(path.endsWith('/') || path === '' ? path + 'index.html' : path);
    if (hit) return serve(hit, req);
    const moved = OLD_SAMPLES.get(path);
    if (moved && !moved.endsWith('.ksy') && !moved.endsWith('.hexpat')) return Response.redirect('/' + moved, 301);
    if (SITE_FILES.has(path + '/index.html')) return Response.redirect(url.pathname + '/' + url.search, 301); // /png → /png/
    // a dictionary entry without its own page (no sample shows it yet) is a row on its section's index
    const row = rowRedirect(path, ROWS);
    if (row) return Response.redirect(row, 302);
    return new Response('Not found', { status: 404 });
  },
});
console.log(`http://localhost:${server.port}/ (MCP at /mcp) · ${SITE_FILES.size} files in memory`);
