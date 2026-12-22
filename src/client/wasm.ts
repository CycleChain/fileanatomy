import { concat, crc32js, INFLATE_MAX, inflateJs } from '../core/bytes';
import type { Codec, Crc32, Inflate } from '../core/bytes';
import type { Hashes } from '../core/model';

interface CoreExports {
  memory: WebAssembly.Memory;
  buffer(): number;
  out_buffer(): number;
  chunk_size(): number;
  crc32_update(crc: number, len: number): number;
  hash_init(): void;
  hash_update(len: number): void;
  hash_final(): number;
  dec_init(codec: number): number;
  dec_input(len: number): void;
  dec_output(last: number): number;
  dec_status(): number;
  dec_used(): number;
  dec_free(): void;
}

export interface Core {
  crc32: Crc32;
  /** Undefined once the module has trapped. */
  hashes: (b: Uint8Array) => Hashes | undefined;
  inflate: Inflate;
}

const CODEC: Record<Codec, number> = { deflate: 0, zlib: 1, zstd: 2 };
const MORE_OUTPUT = 1;
const DONE = 2;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Wraps the Rust module: copies each chunk into its fixed buffer, so memory use does not grow with the file. */
export function coreFrom(instance: WebAssembly.Instance): Core {
  const ex = instance.exports as unknown as CoreExports;
  const size = ex.chunk_size();
  const ptr = ex.buffer();
  const outPtr = ex.out_buffer();
  // views are made after each call: decompression can grow memory and detach older ones
  const feed = (b: Uint8Array, a: number, z: number, each: (n: number, last: boolean) => boolean | void) => {
    // small pieces first: a stream may end after a few bytes, and a gzip file can have a million of them
    for (let o = a, k = Math.min(size, 1 << 12); ; o += k, k = Math.min(size, k * 4)) {
      const n = Math.max(0, Math.min(k, z - o));
      new Uint8Array(ex.memory.buffer, ptr, n).set(b.subarray(o, o + n));
      if (each(n, o + n >= z) === false || o + n >= z) return;
    }
  };
  let dead = false;
  // a trap (a Rust panic, out of memory) can leave the allocator broken, so the module is dropped and the JS path takes over
  const guard =
    <A extends unknown[], R>(fn: (...a: A) => R, fallback: (...a: A) => R) =>
    (...a: A): R => {
      if (dead) return fallback(...a);
      try {
        return fn(...a);
      } catch (e) {
        if (!(e instanceof WebAssembly.RuntimeError)) throw e;
        dead = true;
        return fallback(...a);
      }
    };
  return {
    crc32: guard<Parameters<Crc32>, number>((b, a, z) => {
      let c = 0;
      if (a < z) feed(b, a, z, (n) => void (c = ex.crc32_update(c, n) >>> 0));
      return c;
    }, crc32js),
    hashes: guard<[Uint8Array], Hashes | undefined>((b) => {
      ex.hash_init();
      feed(b, 0, b.length, (n) => ex.hash_update(n));
      const d = new Uint8Array(ex.memory.buffer, ptr, ex.hash_final());
      return { sha256: hex(d.subarray(0, 32)), sha1: hex(d.subarray(32, 52)), md5: hex(d.subarray(52, 68)), crc32: hex(d.subarray(68, 72)) };
    }, () => undefined),
    inflate: guard<Parameters<Inflate>, ReturnType<Inflate>>((b, a, z, codec, cap = INFLATE_MAX) => {
      ex.dec_init(CODEC[codec]);
      const parts: Uint8Array[] = [];
      let total = 0;
      let end = false;
      let err = false;
      feed(b, a, z, (n, last) => {
        ex.dec_input(n);
        for (;;) {
          const w = ex.dec_output(last ? 1 : 0);
          if (w < 0) {
            err = true;
            return false;
          }
          if (w) parts.push(new Uint8Array(ex.memory.buffer, outPtr, w).slice());
          total += w;
          const st = ex.dec_status();
          if (st === DONE) end = true;
          if (st === DONE || total >= cap) return false;
          if (st !== MORE_OUTPUT) return;
        }
      });
      const used = ex.dec_used();
      ex.dec_free();
      return { out: concat(parts, Math.min(total, cap)), end: end && total <= cap, err, used };
    }, inflateJs),
  };
}

/** Loads the WASM core; null when WebAssembly is unavailable or the file fails, so callers keep the JS path. */
export async function loadCore(url: string | URL): Promise<Core | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer());
    return coreFrom(instance);
  } catch {
    return null;
  }
}
