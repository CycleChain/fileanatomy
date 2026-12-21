// The built pages in a real browser: what a reader's first click or key does while the page's sample is still loading, and that every read-order step selects the bytes it names.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { loadSite, serve } from '../src/server/static';

const DIST = 'dist/index.html';
const built = existsSync(DIST) ? statSync(DIST).mtimeMs : 0;
const stale = [...new Bun.Glob('src/{client,view,site,core}/**/*').scanSync()].some((f) => statSync(f).mtimeMs > built);

/** `url: false` starts a separate Chrome instead of joining the one the developer has open. WebKit is Safari's engine, on macOS only. */
const ENGINES: Record<string, Bun.WebView.Backend> = { Chrome: { type: 'chrome', url: false }, WebKit: 'webkit' };
const open = (engine: string) => new Bun.WebView({ backend: ENGINES[engine], width: 1280, height: 600 });
async function starts(engine: string) {
  try {
    await using v = open(engine);
    await v.navigate('about:blank');
    return true;
  } catch {
    return false;
  }
}
const why: Record<string, string> = {};
for (const e in ENGINES) {
  why[e] = stale ? 'dist/ is missing or older than src/, run bun run build' : (await starts(e)) ? '' : e === 'Chrome' ? 'not found (BUN_CHROME_PATH names one)' : 'needs macOS';
  if (why[e]) console.warn(`${e} tests skipped: ${why[e]}`);
}

const site = stale ? new Map() : await loadSite('dist', 0);
/** Samples are answered only once this resolves, so a test decides what happens before the page has its file. */
let gate = Promise.withResolvers<void>();
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname.slice(1);
    if (path.startsWith('samples/')) await gate.promise;
    const hit = path === 'sw.js' ? undefined : site.get(path === '' || path.endsWith('/') ? path + 'index.html' : path);
    return hit ? serve(hit, req) : new Response('Not found', { status: 404 });
  },
});
afterAll(() => {
  gate.resolve();
  server.stop(true);
  Bun.WebView.closeAll();
});

/** Opens a page whose sample does not arrive before release(). */
async function visit(engine: string, path: string) {
  gate = Promise.withResolvers<void>();
  const v = open(engine);
  await v.navigate(new URL(path, server.url).href);
  return v;
}
const release = () => gate.resolve();

/** Waits until `js` is truthy in the page and returns it. */
async function until<T>(v: Bun.WebView, js: string): Promise<T> {
  for (const end = Date.now() + 10_000; Date.now() < end; await Bun.sleep(50)) {
    const r = await v.evaluate<T>(js);
    if (r) return r;
  }
  throw new Error(`never true: ${js}`);
}
/** A real click; click() alone waits forever for an element outside the viewport. */
async function click(v: Bun.WebView, selector: string) {
  await v.scrollTo(selector, { timeout: 5000 });
  await v.click(selector, { timeout: 5000 });
}
/** Opens a tab beside the hex view; its code loads on the click. */
async function tab(v: Bun.WebView, id: string) {
  await click(v, `#tab-${id}`);
  await until(v, `!document.querySelector('#${id}').hidden`);
}
/** With Shift, which the steps ignore: Bun gives WebKit a bare arrow as an editing command, and the page gets no keydown. */
const arrowDown = (v: Bun.WebView) => v.press('ArrowDown', { modifiers: ['Shift'] });
const DETAILS = `document.querySelector('#det').innerText`;
/** One test per engine. */
function browser(name: string, run: (engine: string) => Promise<void>) {
  for (const e in ENGINES) test.skipIf(!!why[e])(`${e}: ${name}`, () => run(e), 30_000);
}

browser('the first click on a read-order step selects its bytes', async (engine) => {
  await using v = await visit(engine, '/sqlite/');
  await tab(v, 'tour');
  await click(v, '#tour [data-si="2"]');
  release();
  expect(await until<string>(v, `document.querySelector('#tour [aria-current]')?.dataset.si`)).toBe('2');
  expect(await v.evaluate<string>(DETAILS)).toContain('0x12 – 0x13');
});

browser('the first arrow key on a read-order step moves to the next one', async (engine) => {
  await using v = await visit(engine, '/wav/');
  await tab(v, 'tour');
  await v.evaluate(`document.querySelector('#tour [data-si="0"]').focus()`);
  await arrowDown(v);
  release();
  expect(await until<string>(v, `document.querySelector('#tour [aria-current]')?.dataset.si`)).toBe('1');
  expect(await v.evaluate<string>('document.activeElement.dataset.si')).toBe('1');
});

browser('the arrow keys go on from a step that was clicked', async (engine) => {
  await using v = await visit(engine, '/wav/');
  release();
  await tab(v, 'tour');
  await click(v, '#tour [data-si="1"]');
  await until(v, `document.querySelector('#tour [aria-current]')?.dataset.si === '1'`);
  await arrowDown(v);
  await until(v, `document.querySelector('#tour [aria-current]').dataset.si === '2'`);
});

browser('the first click on a finding shows its evidence', async (engine) => {
  await using v = await visit(engine, '/pe/');
  await click(v, '#traits li:nth-child(2) [data-to]');
  release();
  expect(await until<string>(v, `document.querySelector('#traits [aria-current]')?.dataset.to`)).toBe(String(0x98));
  expect(await v.evaluate<string>(DETAILS)).toContain('0x98 – 0x9F');
});

browser('the first click on the ribbon selects the field under the pointer', async (engine) => {
  await using v = await visit(engine, '/sqlite/');
  const before = await v.evaluate<string>(DETAILS);
  const bar = '#rib .seg:nth-child(3) .bar';
  await click(v, bar);
  release();
  await until(v, `${DETAILS} !== ${JSON.stringify(before)}`);
  const first = await v.evaluate<string>(DETAILS);
  await click(v, bar);
  await Bun.sleep(200);
  expect(first).toBe(await v.evaluate<string>(DETAILS));
});

browser('a click on a region name in the ribbon selects the whole region', async (engine) => {
  await using v = await visit(engine, '/elf/');
  await click(v, '#rib .seg:nth-child(2) .lb');
  release();
  expect(await until<string>(v, `document.querySelector('#hex i.rng') && ${DETAILS}`)).toMatch(/ELF header\n+0x10 – 0x3F · 48 byte/);
  expect(await v.evaluate<number>(`document.querySelectorAll('#hex i.rng').length`)).toBe(48);
  expect(await v.evaluate<string>(`document.querySelector('#rib .seg.on .lb').textContent`)).toBe('ELF header');
  expect(await v.evaluate<string>(`document.querySelector('#lst tr[aria-current]').textContent`)).toContain('e_type');
});

browser('the Pixels tab draws the image without anything else being touched', async (engine) => {
  await using v = await visit(engine, '/bmp/');
  release();
  await tab(v, 'px');
  await v.scrollTo('#pxb');
  await until(v, `(() => { const c = document.querySelector('#pxb canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean); })()`);
});

// WebKit's view has no service workers to test with
test.skipIf(!!why.Chrome)('Chrome: the first visit saves the code and the opened page only; offline, another page leads to the home page', async () => {
  const asked: string[] = [];
  const own = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname.slice(1);
      asked.push(path);
      const hit = site.get(path === '' || path.endsWith('/') ? path + 'index.html' : path);
      return hit ? serve(hit, req) : new Response('Not found', { status: 404 });
    },
  });
  const at = (p: string) => new URL(p, own.url).href;
  await using v = open('Chrome');
  await v.navigate(at('/tr/elf/'));
  await until(v, `caches.match('/tr/elf/').then((p) => p && caches.match(document.querySelector('[data-src]').dataset.src)).then(Boolean)`);
  expect(await v.evaluate<boolean>(`caches.match('/tr/png/').then(Boolean)`)).toBe(false);
  // about 130 small files: the code, with one or two per format; the 476 pages would show here
  expect(asked.length).toBeLessThan(200);
  own.stop(true);
  await v.navigate(at('/tr/elf/'));
  expect(await v.evaluate<string>(`document.querySelector('h1').textContent`)).toBe('ELF');
  await click(v, '#rib .seg:nth-child(2) .lb');
  await until(v, `document.querySelector('#hex i.rng')`);
  await v.navigate(at('/tr/png/'));
  expect(await v.evaluate<string>(`location.pathname`)).toBe('/tr/');
}, 60_000);

test.skipIf(!!why.Chrome)('Chrome: a page opened before a deploy works offline after it, in its new version', async () => {
  let deploy = 1;
  const own = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname.slice(1);
      const hit = site.get(path === '' || path.endsWith('/') ? path + 'index.html' : path);
      if (!hit || (deploy > 1 && path === 'tr/gif/')) return new Response('Not found', { status: 404 });
      if (deploy === 1 || !/^(sw\.js|tr\/png\/)$/.test(path)) return serve(hit, req);
      if (path === 'tr/png/') return new Response('<h1>PNG, second version</h1>', { headers: { 'content-type': 'text/html' } });
      const js = await Bun.file('dist/sw.js').text();
      const next = js.replace(/(["'`])(fa-)?[0-9a-f]{12}\1/, '$1$2second-build$1');
      if (next === js) throw new Error('no version in sw.js');
      return new Response(next, { headers: { 'content-type': 'text/javascript' } });
    },
  });
  const at = (p: string) => new URL(p, own.url).href;
  const has = (p: string) => `caches.match('${p}').then(Boolean)`;
  await using v = open('Chrome');
  for (const p of ['/tr/elf/', '/tr/png/', '/tr/gif/']) {
    await v.navigate(at(p));
    await until(v, has(p));
    await Bun.sleep(1000); // a page left while it loads keeps the old worker busy, and Chrome holds the new one back
  }
  deploy = 2;
  await v.navigate(at('/tr/elf/'));
  await v.evaluate(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => 1)`);
  await until(v, `caches.keys().then((k) => k.length === 1 && k[0] === 'fa-second-build')`);
  expect(await v.evaluate<boolean>(has('/tr/gif/'))).toBe(false);
  own.stop(true);
  await v.navigate(at('/tr/png/'));
  expect(await v.evaluate<string>(`document.querySelector('h1').textContent`)).toBe('PNG, second version');
  await v.navigate(at('/tr/elf/'));
  expect(await v.evaluate<string>(`document.querySelector('h1').textContent`)).toBe('ELF');
}, 60_000);

browser('the slice picker lists another processor\'s code of a universal file', async (engine) => {
  await using v = await visit(engine, '/macho/');
  release();
  await until(v, `document.querySelector('#hex i')`);
  await click(v, '#dis > summary');
  await until(v, `document.querySelector('#dis-l tr[data-o]')`);
  expect(await v.evaluate<boolean>(`document.querySelector('#dis-sw').hidden`)).toBe(true);
  const preset = `[...document.querySelectorAll('button')].find((x) => /universal\\.o/.test(x.outerHTML))`;
  await until(v, preset);
  await v.evaluate(`${preset}.click()`);
  await until(v, `!document.querySelector('#dis-sw').hidden`);
  expect(await v.evaluate<string>(`[...document.querySelector('#dis-sl').options].map((x) => x.textContent).join()`)).toBe('x86,x86-64,ARM64');
  await v.evaluate(`(() => { const s = document.querySelector('#dis-sl'); s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(v, `/^add w0/.test([...document.querySelectorAll('#dis-l tr[data-o]')].map((r) => r.querySelector('.dm').textContent + ' ' + r.querySelector('.dop').textContent).find((x) => x.startsWith('add')) ?? '')`);
  expect(await v.evaluate<string>(`document.querySelector('#dis-fn').selectedOptions[0].textContent`)).toContain('_add');
});

/** Every format page that ships a read-order tour, with its steps' [o, n] and the sample it opens with, read from the built HTML. */
const tours = stale
  ? []
  : [...new Bun.Glob('dist/*/index.html').scanSync()].flatMap((f) => {
      const html = readFileSync(f, 'utf8');
      const steps = [...html.matchAll(/data-si=(\d+) data-to=(\d+) data-tn=(\d+)/g)].map((x) => ({ i: x[1]!, o: +x[2]!, n: +x[3]! }));
      const src = html.match(/data-id="sample" data-src="\.\.\/([^"]+)"/)?.[1];
      return steps.length && src ? [{ path: '/' + f.split('/')[1] + '/', src, steps }] : [];
    });
const H = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
const hx = (v: number) => '0x' + v.toString(16).toUpperCase();

for (const e in ENGINES)
  test.skipIf(!!why[e] || !tours.length)(`${e}: the first and last read-order step of every tour select the bytes they name`, async () => {
    expect(tours.length).toBeGreaterThan(40);
    const bad: string[] = [];
    for (const { path, src, steps } of tours) {
      const b = new Uint8Array(await Bun.file(src).arrayBuffer());
      await using v = await visit(e, path);
      release();
      await tab(v, 'tour');
      for (const s of [steps[0]!, steps.at(-1)!]) {
        await click(v, `#tour [data-si="${s.i}"]`);
        await until(v, `document.querySelector('#tour [aria-current]')?.dataset.si === '${s.i}' && document.querySelector('#tour .tsx')`);
        const last = Math.min(b.length - 1, s.o + Math.max(1, s.n) - 1);
        const want = [...b.subarray(s.o, s.o + Math.min(s.n, 24))].map(H).join(' ') + (s.n > 24 ? ' …' : '');
        const [shown, det, cell] = await v.evaluate<[string, string, string]>(
          `[document.querySelector('#tour .tsx').textContent, ${DETAILS}, document.querySelector('#hex i.rng')?.textContent ?? '']`,
        );
        if (shown !== want) bad.push(`${path} step ${s.i}: shows ${shown.slice(0, 40)}, file has ${want.slice(0, 40)}`);
        if (!det.includes(`${hx(s.o)} – ${hx(last)}`)) bad.push(`${path} step ${s.i}: details miss ${hx(s.o)} – ${hx(last)}`);
        if (cell !== H(b[s.o]!)) bad.push(`${path} step ${s.i}: first marked hex cell ${cell}, byte is ${H(b[s.o]!)}`);
      }
    }
    expect(bad).toEqual([]);
  }, 600_000);
