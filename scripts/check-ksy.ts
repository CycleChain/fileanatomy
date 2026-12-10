// Compiles samples/<key>/<key>.ksy with the Kaitai Struct compiler and parses that folder's sample
// with it, printing the top-level fields. `bun scripts/check-ksy.ts [key…]`; exits 1 on any failure.
import { createRequire } from 'node:module';
import { FORMATS } from '../src/formats';

const require = createRequire(import.meta.url);
const compiler = require('kaitai-struct-compiler');
const KaitaiStream = require('kaitai-struct/KaitaiStream');

/** Compiles one spec to JavaScript and returns its root class. Specs here import nothing. */
export async function load(ksy: string) {
  const spec = Bun.YAML.parse(ksy) as { meta: { id: string } };
  const files: Record<string, string> = await compiler.compile('javascript', spec, null, false);
  const mod = { exports: {} as Record<string, unknown> };
  const scope: Record<string, unknown> = {};
  for (const code of Object.values(files)) {
    // UMD: define nothing, hand it CommonJS with the runtime as its one dependency
    new Function('module', 'exports', 'require', 'define', 'self', code)(mod, mod.exports, (n: string) => (n.includes('KaitaiStream') ? KaitaiStream : scope[n]), undefined, scope);
  }
  const name = spec.meta.id.split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
  const Root = (mod.exports[name] ?? (mod.exports as unknown)) as new (s: unknown) => Record<string, unknown>;
  return Root;
}

/** Parses `bytes`, touching every instance so lazy fields are checked too. */
export function parseWith(Root: new (s: unknown) => Record<string, unknown>, bytes: Uint8Array) {
  const root = new Root(new KaitaiStream(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  const seen = new Set<unknown>();
  const walk = (o: unknown, depth: number): void => {
    if (!o || typeof o !== 'object' || seen.has(o) || depth > 40) return;
    seen.add(o);
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1));
    if (ArrayBuffer.isView(o)) return;
    for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(o))) {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(o), k);
      if (d?.get && !k.startsWith('_')) walk((o as Record<string, unknown>)[k], depth + 1);
    }
    for (const [k, v] of Object.entries(o)) if (!k.startsWith('_')) walk(v, depth + 1);
  };
  walk(root, 0);
  return root;
}

/** The sample's bytes; a PEM sample is decoded to the DER that Kaitai and ImHex read. */
export async function sampleBytes(sample: string) {
  const b = new Uint8Array(await Bun.file(`samples/${sample}`).arrayBuffer());
  const pem = /-----BEGIN [A-Z0-9 ]+-----([\s\S]*?)-----END/.exec(new TextDecoder().decode(b));
  return pem ? Uint8Array.fromBase64(pem[1]!.replace(/\s+/g, '')) : b;
}

if (import.meta.main) {
  const keys = process.argv.slice(2);
  let failed = 0;
  for (const f of FORMATS.filter((x) => !keys.length || keys.includes(x.key))) {
    const ksy = Bun.file(`samples/${f.key}/${f.key}.ksy`);
    if (!(await ksy.exists())) {
      console.log(`${f.key}: no .ksy`);
      failed++;
      continue;
    }
    try {
      const root = parseWith(await load(await ksy.text()), await sampleBytes(f.sample));
      const top = Object.keys(root).filter((k) => !k.startsWith('_'));
      console.log(`${f.key}: ok · ${top.join(', ')}`);
    } catch (e) {
      failed++;
      console.log(`${f.key}: FAIL · ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
