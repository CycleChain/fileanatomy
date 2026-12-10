// Builds the static site into dist/: home, category and format pages in every language,
// the client bundle and the Rust/WASM core (run `bun run build:wasm` first).
import { cp, mkdir, rm } from 'node:fs/promises';
import { LANGS } from '../src/core/i18n';
import { CATEGORIES, FORMATS } from '../src/formats';
import { categoryPage, formatPage, homePage, pathOf } from '../src/site/page';

const OUT = 'dist';
const WASM = 'wasm/target/wasm32-unknown-unknown/release/fa_core.wasm';

await rm(OUT, { recursive: true, force: true });
const result = await Bun.build({
  entrypoints: ['src/client/main.ts'],
  outdir: `${OUT}/assets`,
  target: 'browser',
  splitting: true,
  minify: true,
  naming: { entry: '[name].[ext]', chunk: '[name]-[hash].[ext]' },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
if (!(await Bun.file(WASM).exists())) {
  console.error(`Missing ${WASM}: run \`bun run build:wasm\` (needs Rust and the wasm32-unknown-unknown target).`);
  process.exit(1);
}
await cp(WASM, `${OUT}/assets/fa_core.wasm`);
await cp('src/site/style.css', `${OUT}/assets/style.css`);
await cp('samples', `${OUT}/samples`, { recursive: true });

const pages: [string, string][] = [];
for (const lang of LANGS) {
  pages.push([pathOf(lang), homePage(lang)]);
  for (const c of CATEGORIES) pages.push([pathOf(lang, c.key), categoryPage(lang, c)]);
  for (const f of FORMATS) {
    const bytes = new Uint8Array(await Bun.file(`samples/${f.sample}`).arrayBuffer());
    pages.push([pathOf(lang, f.key), formatPage(lang, f, bytes)]);
  }
}
for (const [path, html] of pages) {
  await mkdir(`${OUT}/${path}`, { recursive: true });
  await Bun.write(`${OUT}/${path}index.html`, html);
}

for (const o of result.outputs) console.log(`${o.path.replace(process.cwd() + '/', '')}  ${(o.size / 1024).toFixed(1)} KB`);
console.log(`${OUT}/assets/fa_core.wasm  ${(Bun.file(WASM).size / 1024).toFixed(1)} KB`);
console.log(`${pages.length} pages written to ${OUT}/`);
