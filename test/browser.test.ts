// The built pages in a real browser: what a reader's first click or key does while the page's sample is still loading.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, statSync } from 'node:fs';
import { loadSite, serve } from '../src/server/static';

const DIST = 'dist/index.html';
const built = existsSync(DIST) ? statSync(DIST).mtimeMs : 0;
const stale = [...new Bun.Glob('src/{client,view,site,core}/**/*').scanSync()].some((f) => statSync(f).mtimeMs > built);

/** A page of its own; `url: false` starts a separate Chrome instead of joining the one the developer has open. */
const open = () => new Bun.WebView({ backend: { type: 'chrome', url: false }, width: 1280, height: 600 });
async function chrome() {
  try {
    await using v = open();
    await v.navigate('about:blank');
    return true;
  } catch {
    return false;
  }
}
const why = stale ? 'dist/ is missing or older than src/, run bun run build' : (await chrome()) ? '' : 'no Chrome found (BUN_CHROME_PATH names one)';
if (why) console.warn(`browser tests skipped: ${why}`);

const site = why ? new Map() : await loadSite('dist', 0);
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
async function visit(path: string) {
  gate = Promise.withResolvers<void>();
  const v = open();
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
const DETAILS = `document.querySelector('#det').innerText`;
const browser = test.skipIf(!!why);

browser('the first click on a read-order step selects its bytes', async () => {
  await using v = await visit('/sqlite/');
  await tab(v, 'tour');
  await click(v, '#tour [data-si="2"]');
  release();
  expect(await until<string>(v, `document.querySelector('#tour [aria-current]')?.dataset.si`)).toBe('2');
  expect(await v.evaluate<string>(DETAILS)).toContain('0x12 – 0x13');
}, 30_000);

browser('the first arrow key on a read-order step moves to the next one', async () => {
  await using v = await visit('/wav/');
  await tab(v, 'tour');
  await v.evaluate(`document.querySelector('#tour [data-si="0"]').focus()`);
  await v.press('ArrowDown');
  release();
  expect(await until<string>(v, `document.querySelector('#tour [aria-current]')?.dataset.si`)).toBe('1');
  expect(await v.evaluate<string>('document.activeElement.dataset.si')).toBe('1');
}, 30_000);

browser('the first click on a finding shows its evidence', async () => {
  await using v = await visit('/pe/');
  await click(v, '#traits li:nth-child(2) [data-to]');
  release();
  expect(await until<string>(v, `document.querySelector('#traits [aria-current]')?.dataset.to`)).toBe(String(0x98));
  expect(await v.evaluate<string>(DETAILS)).toContain('0x98 – 0x9F');
}, 30_000);

browser('the first click on the ribbon selects the field under the pointer', async () => {
  await using v = await visit('/sqlite/');
  const before = await v.evaluate<string>(DETAILS);
  const bar = '#rib .seg:nth-child(3) .bar';
  await click(v, bar);
  release();
  await until(v, `${DETAILS} !== ${JSON.stringify(before)}`);
  const first = await v.evaluate<string>(DETAILS);
  await click(v, bar);
  await Bun.sleep(200);
  expect(first).toBe(await v.evaluate<string>(DETAILS));
}, 30_000);

browser('the Pixels tab draws the image without anything else being touched', async () => {
  await using v = await visit('/bmp/');
  release();
  await tab(v, 'px');
  await v.scrollTo('#pxb');
  await until(v, `(() => { const c = document.querySelector('#pxb canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean); })()`);
}, 30_000);
