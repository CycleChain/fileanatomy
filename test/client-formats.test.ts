// The browser's registry, which downloads parsers one by one, against the one the server and the build use.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { listingOf, parse, parseFile } from '../src/client/formats';
import { archiveEntries } from '../src/core/archive';
import { FORMATS, parse as parseSync, parseFile as parseFileSync } from '../src/formats';
import { LOAD } from '../src/formats/load';
import type { FormatKey } from '../src/formats/kinds';

const files = [...new Bun.Glob('*/**/*').scanSync({ cwd: 'samples' })].filter((f) => !/\.(json|ksy|hexpat|md)$/.test(f)).sort();
const read = (f: string) => new Uint8Array(readFileSync('samples/' + f));

test('every format loads the parser the registry names', async () => {
  for (const f of FORMATS) expect(await LOAD[f.key as FormatKey](), f.key).toBe(f.parser);
});

test('every sample gives the same model and listing', async () => {
  expect(files.length).toBeGreaterThan(200);
  for (const f of files) {
    const [a, b] = [await parseFile(read(f), 'en'), parseFileSync(read(f), 'en')];
    // a search that its time cap cut short may stop elsewhere
    if (!a.m.scan && !b.m.scan) expect(a.m, f).toEqual(b.m);
    expect(await listingOf(a.m.fmt, a.b), f).toEqual(archiveEntries(b.m.fmt, b.b));
  }
}, 60_000);

test('a file hidden in another one is found, though its parser was not loaded', async () => {
  // a process of its own: the tests above loaded every parser
  const run = Bun.spawnSync(['bun', '-e', `
    const { parse } = await import('./src/client/formats');
    const read = async (f) => new Uint8Array(await Bun.file('samples/' + f).arrayBuffer());
    const a = await read('bmp/sample.bmp');
    const c = await read('gif/sample.gif');
    const m = await parse(Uint8Array.from([...a, ...c]), 'en');
    console.log(JSON.stringify(m.traits.map((t) => [t.kind, t.name])));
  `]);
  expect(run.stderr.toString()).toBe('');
  expect(JSON.parse(run.stdout.toString())).toContainEqual(['embedded', 'GIF']);
});

test('a full scan gives what the registry finds', async () => {
  const b = Uint8Array.from([...read('bmp/sample.bmp'), ...read('gif/sample.gif')]);
  expect((await parse(b, 'en', { full: true })).traits).toEqual(parseSync(b, 'en', { full: true }).traits);
});

test.skipIf(!existsSync('dist/assets/parse-worker.js'))('the built worker downloads a small core, and no format brings the others', () => {
  const text = (f: string) => readFileSync('dist/assets/' + f, 'utf8');
  /** A file with everything it imports statically. */
  const closure = (f: string, seen = new Set<string>()) => {
    if (seen.has(f)) return seen;
    seen.add(f);
    for (const [, x] of text(f).matchAll(/(?:from|import)"\.\/([^"]+)"/g)) closure(x!, seen);
    return seen;
  };
  const size = (fs: Iterable<string>) => [...fs].reduce((n, f) => n + gzipSync(text(f)).length, 0);
  const worker = closure('parse-worker.js');
  expect(size(worker)).toBeLessThan(60_000);
  const lazy = [...worker].flatMap((f) => [...text(f).matchAll(/import\("\.\/([^"]+)"\)/g)].map((m) => m[1]!));
  expect(new Set(lazy).size).toBeGreaterThan(65);
  for (const f of lazy) expect(size([...closure(f)].filter((x) => !worker.has(x))), f).toBeLessThan(80_000);
});
