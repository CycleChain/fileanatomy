// Serves dist/ locally, the way a static host would.
import { resolve, sep } from 'node:path';

const ROOT = resolve('dist');
const port = Number(process.env.PORT ?? 4173);

Bun.serve({
  port,
  async fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(ROOT, '.' + path);
    if (!file.startsWith(ROOT + sep)) return new Response('Forbidden', { status: 403 });
    const f = Bun.file(file);
    return (await f.exists()) ? new Response(f) : new Response('Not found', { status: 404 });
  },
});
console.log(`http://localhost:${port}/`);
