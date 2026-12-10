import type { Crc32 } from '../core/bytes';

interface CoreExports {
  memory: WebAssembly.Memory;
  buffer(): number;
  chunk_size(): number;
  crc32_update(crc: number, len: number): number;
}

/** Wraps the Rust module: copies each chunk into its fixed buffer, so memory use does not grow with the file. */
export function crc32From(instance: WebAssembly.Instance): Crc32 {
  const ex = instance.exports as unknown as CoreExports;
  const size = ex.chunk_size();
  const ptr = ex.buffer();
  return (b, a, z) => {
    let c = 0;
    for (let o = a; o < z; o += size) {
      const n = Math.min(size, z - o);
      new Uint8Array(ex.memory.buffer, ptr, n).set(b.subarray(o, o + n));
      c = ex.crc32_update(c, n) >>> 0;
    }
    return c;
  };
}

/** Loads the WASM core; null when WebAssembly is unavailable or the file fails, so callers keep the JS path. */
export async function loadCrc32(url: string | URL): Promise<Crc32 | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer());
    return crc32From(instance);
  } catch {
    return null;
  }
}
