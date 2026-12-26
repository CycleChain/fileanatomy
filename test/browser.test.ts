// The built pages in a real browser: what a reader's first click or key does while the page's sample is still loading, and that every read-order step selects the bytes it names.
import { afterAll, expect, test } from 'bun:test';
import { zipSync } from 'fflate';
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
  expect(await v.evaluate<string>(`document.querySelector('h1').textContent`)).toBe('ELF dosya formatı');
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
  expect(await v.evaluate<string>(`document.querySelector('h1').textContent`)).toBe('ELF dosya formatı');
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

const READ = `document.querySelector('#read').innerText`;
const NAME = `document.querySelector('#read b')?.textContent`;
const BACK = '#read .pb';
/** The selector of the Open button of a file in the Contents tab. */
const enter = (path: string) => `#arc .to[aria-label$="${path}"]`;

/** Opens a file through the page's file input. */
const give = (v: Bun.WebView, name: string, b: Uint8Array) =>
  v.evaluate(`(() => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from([${b}])], '${name}')); const i = document.querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);

browser('a file inside a ZIP opens in place of it, and Back returns to its row', async (engine) => {
  await using v = await visit(engine, '/zip/');
  const note = await v.evaluate<string>(`document.querySelector('#read .note').textContent`);
  // the first click on the page, before the sample is there
  await tab(v, 'arc');
  await click(v, enter('notes/readme.md'));
  release();
  expect(await until<string>(v, `document.querySelector('${BACK}') && ${READ}`)).toMatch(/notes\/readme\.md in sample\.zip: compressed with Deflate, \d+ byte packed and 121 byte unpacked\. Offsets here count from the start of this file\./);
  expect(await v.evaluate<string>(NAME)).toBe('readme.md');
  expect(await v.evaluate<boolean>(`document.activeElement === document.querySelector('${BACK}')`)).toBe(true);
  await click(v, BACK);
  await until(v, `${NAME} === 'sample.zip'`);
  await until(v, `document.activeElement?.matches('${enter('notes/readme.md')}')`);
  expect(await v.evaluate<string>(`document.querySelector('#read .note').textContent`)).toBe(note);
});

browser('a compressed Blender file in a ZIP is told with its own size and that it was decompressed', async (engine) => {
  await using v = await visit(engine, '/zip/');
  release();
  const packed = Bun.zstdCompressSync(readFileSync('samples/blend/sample.blend'));
  await give(v, 'a.zip', zipSync({ 'x.blend': [packed, { level: 0 }] }));
  await until(v, `${NAME} === 'a.zip'`);
  await tab(v, 'arc');
  await click(v, enter('x.blend'));
  const note = await until<string>(v, `${NAME} === 'x.blend' && document.querySelector('#read .note').textContent`);
  expect(note).toContain(`stored without compression, ${packed.length.toLocaleString('en-US')} byte.`);
  expect(note).toContain('decompressed bytes are shown');
});

browser('a format request describes the file shown from inside an opened archive, and the archive again after Back', async (engine) => {
  await using v = await visit(engine, '/zip/');
  release();
  await give(v, 'a.zip', zipSync({ 'x.foo': new TextEncoder().encode('FOOBAR') }));
  await until(v, `${NAME} === 'a.zip'`);
  await tab(v, 'arc');
  await click(v, enter('x.foo'));
  await until(v, `${NAME} === 'x.foo'`);
  const asked = `document.querySelector('#rq[open] dl')?.innerText`;
  await click(v, '#read [cw-action="report#open"]');
  expect(await until<string>(v, asked)).toMatch(/\.foo[^]*6 byte[^]*46 4F 4F 42 41 52/);
  await v.evaluate(`document.querySelector('#rq').close()`);
  await click(v, BACK);
  await until(v, `${NAME} === 'a.zip'`);
  await click(v, '.acts [cw-action="report#open"]');
  expect(await until<string>(v, asked)).toMatch(/\.zip[^]*50 4B 03 04/);
});

browser('what was asked for last is shown, whatever arrives later', async (engine) => {
  await using v = await visit(engine, '/zip/');
  // a file opened while the page's own sample is on its way
  await click(v, '#hex .r:nth-child(2) .h i');
  await give(v, 'mine.zip', zipSync({ 'a.txt': new TextEncoder().encode('AAAA') }));
  await until(v, `${NAME} === 'mine.zip'`);
  const hex = await v.evaluate<string>(`document.querySelector('#hex').textContent`);
  release();
  await Bun.sleep(500);
  expect(await v.evaluate<string>(`document.querySelector('#hex').textContent`)).toBe(hex);
  // an entry opened while a preset is on its way
  gate = Promise.withResolvers<void>();
  await click(v, '#presets .pcur');
  await click(v, '#plist button:nth-child(2)');
  await tab(v, 'arc');
  await click(v, enter('a.txt'));
  await until(v, `${NAME} === 'a.txt'`);
  release();
  await Bun.sleep(500);
  expect(await v.evaluate<string>(NAME)).toBe('a.txt');
});

browser('a page swapped in without a reload never shows a file of the page before', async (engine) => {
  for (const preset of [false, true]) {
    await using v = await visit(engine, '/zip/');
    if (preset) {
      release();
      await tab(v, 'arc');
      await click(v, enter('hello.txt'));
      await until(v, `${NAME} === 'hello.txt'`);
      gate = Promise.withResolvers<void>();
      await click(v, '#presets .pcur');
      await click(v, '#plist button:nth-child(2)');
    } else await click(v, '#hex .r:nth-child(2) .h i');
    // links swap the page while the AI model is loaded
    await v.evaluate(`(() => { document.documentElement.dataset.ai = 'on'; const a = document.createElement('a'); a.href = '/tar/'; document.body.append(a); a.click(); })()`);
    await until(v, `location.pathname === '/tar/' && document.querySelector('h1').textContent === 'tar file format'`);
    const shown = `document.querySelector('#hex .a').textContent + ${NAME} + !!document.querySelector('${BACK}')`;
    const before = await v.evaluate<string>(shown);
    release();
    await Bun.sleep(500);
    expect(await v.evaluate<string>(shown)).toBe(before);
  }
});

browser('a chunk of a region file opens as NBT', async (engine) => {
  await using v = await visit(engine, '/mca/');
  release();
  await tab(v, 'arc');
  await click(v, enter('chunk 1, 0.nbt'));
  expect(await until<string>(v, `document.querySelector('${BACK}') && ${READ}`)).toContain('NBT');
  await click(v, BACK);
  await until(v, `${NAME} === 'sample.mca'`);
});

browser('an archive in an archive opens, and Back goes up one level at a time', async (engine) => {
  await using v = await visit(engine, '/tr/deb/');
  release();
  await tab(v, 'arc');
  expect(await v.evaluate<string>(`document.querySelector('${enter('control.tar.gz')}').textContent`)).toBe('Aç');
  await click(v, enter('control.tar.gz'));
  await until(v, `${NAME} === 'control.tar.gz'`);
  await tab(v, 'arc');
  await click(v, enter('control'));
  expect(await until<string>(v, `${NAME} === 'control' && ${READ}`)).toContain('control.tar.gz içindeki');
  await click(v, BACK);
  await until(v, `${NAME} === 'control.tar.gz' && !document.querySelector('#arc').hidden`);
  await click(v, BACK);
  await until(v, `${NAME} === 'sample.deb' && !document.querySelector('${BACK}')`);
});

browser('BZip2 in a 7z and a COFF object in a .lib open; the decoder and the format load when they are needed', async (engine) => {
  await using v = await visit(engine, '/sevenzip/');
  release();
  await give(v, 'bz.7z', Uint8Array.from(Buffer.from('N3q8ryccAARhRrpkNgAAAAAAAABWAAAAAAAAAHOBp3JCWmg5MUFZJlNZ2FyJHAAAC9GAABBAAAIBhIAgADEMAFU1GF/JVkNMrJU04XckU4UJDYXIkcABBAYAAQk2AAcLAQABAwQCAgwgAAgNAgkQCgHeFu8w3gUrzwAABQIZBAAAAAARGQBhAC4AdAB4AHQAAABiAC4AdAB4AHQAAAAVCgEAIICkgSCApIEAAA==', 'base64')));
  await until(v, `${NAME} === 'bz.7z'`);
  await tab(v, 'arc');
  await click(v, enter('b.txt'));
  await until(v, `${NAME} === 'b.txt'`);
  expect(await v.evaluate<string>(READ)).toContain('b.txt in bz.7z: compressed with BZip2 as part of a longer stream, 16 byte unpacked.');
  await give(v, 'windows.lib', new Uint8Array(await Bun.file('samples/ar/presets/windows.lib').arrayBuffer()));
  await until(v, `${NAME} === 'windows.lib'`);
  await tab(v, 'arc');
  await click(v, '#arc .to[aria-label$=".obj"]');
  await until(v, `${NAME}?.endsWith('.obj')`);
  expect(await v.evaluate<string>(`document.querySelector('#read').innerText`)).toContain('COFF object');
});

browser('a file that cannot be opened leaves the archive and its Back button in place', async (engine) => {
  await using v = await visit(engine, '/sevenzip/');
  release();
  await give(v, 'ppmd.7z', Uint8Array.from(Buffer.from('N3q8ryccAARAltzUCAAAAAAAAABWAAAAAAAAALr5MFYAYKmJ4znsJgEEBgABCQgABwsBAAEjAwQBBQYAAAAgDAQACA0CCQIKAQeh6t3E8sf2AAAFAhEZAGEALgB0AHgAdAAAAGIALgB0AHgAdAAAABUKAQAggKSBIICkgQAA', 'base64')));
  await until(v, `${NAME} === 'ppmd.7z'`);
  await tab(v, 'arc');
  await until(v, `document.querySelector('#arc').innerText.includes('needs more than 256 MB of memory')`);
  expect(await v.evaluate<number>(`document.querySelectorAll('#arc .to').length`)).toBe(0);
  // the reason wraps before a short name is cut
  await v.evaluate(`document.querySelector('#arc').style.width = '327px'`);
  expect(await v.evaluate<string>(`[...document.querySelectorAll('#arc .tf span:first-of-type')].filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent).join()`)).toBe('');
  // a ZIP in a ZIP; the inner one holds a file whose deflate data is all 0xFF
  const inner = zipSync({ 'bad.txt': new TextEncoder().encode('hello '.repeat(99)), 'good.txt': new TextEncoder().encode('hello') });
  inner.fill(0xff, 37, 37 + (inner[18]! | (inner[19]! << 8)));
  await give(v, 'out.zip', zipSync({ 'in.zip': inner }));
  await until(v, `${NAME} === 'out.zip'`);
  await tab(v, 'arc');
  await click(v, enter('in.zip'));
  await until(v, `${NAME} === 'in.zip'`);
  await tab(v, 'arc');
  for (let i = 0; i < 2; i++) {
    await click(v, enter('bad.txt'));
    expect(await until<string>(v, `document.querySelector('#read [role=alert]')?.textContent`)).toBe('Could not open bad.txt: its compressed data is damaged, and nothing could be unpacked.');
    expect(await v.evaluate<number>(`document.querySelectorAll('#read [role=alert]').length`)).toBe(1);
    expect(await v.evaluate<string>(NAME)).toBe('in.zip');
  }
  await click(v, enter('good.txt'));
  await until(v, `${NAME} === 'good.txt' && !document.querySelector('#read [role=alert]')`);
  await click(v, BACK);
  await until(v, `${NAME} === 'in.zip'`);
  await click(v, BACK);
  await until(v, `${NAME} === 'out.zip'`);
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
