// Builds the static site into dist/: one pre-rendered page per sample, plus the client bundle.
import { cp, mkdir, rm } from 'node:fs/promises';
import { page } from '../src/site/page';
import { SAMPLES } from '../src/site/samples';

const OUT = 'dist';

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
await cp('src/site/style.css', `${OUT}/assets/style.css`);
await cp('samples', `${OUT}/samples`, { recursive: true });

for (const s of SAMPLES) {
  const bytes = new Uint8Array(await Bun.file(`samples/${s.file}`).arrayBuffer());
  await mkdir(`${OUT}/${s.path}`, { recursive: true });
  await Bun.write(`${OUT}/${s.path}index.html`, page(s, bytes));
}

for (const o of result.outputs) console.log(`${o.path.replace(process.cwd() + '/', '')}  ${(o.size / 1024).toFixed(1)} KB`);
console.log(`${SAMPLES.length} pages written to ${OUT}/`);
