import { expect, test } from 'bun:test';
import { crc32js } from '../src/core/bytes';
import { crc32From } from '../src/client/wasm';

const WASM = 'wasm/target/wasm32-unknown-unknown/release/fa_core.wasm';

test('Rust/WASM CRC-32 matches the JS reference, across chunk boundaries', async () => {
  const { instance } = await WebAssembly.instantiate(await Bun.file(WASM).arrayBuffer());
  const crc = crc32From(instance);
  expect(crc(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xcbf43926);
  // 3 MB + 5 bytes: three full 1 MB chunks and a remainder
  const data = new Uint8Array(3 * 1024 * 1024 + 5);
  for (let i = 0; i < data.length; i++) data[i] = (i * 2654435761) >>> 24;
  for (const [a, z] of [[0, data.length], [7, data.length - 3], [1024 * 1024 - 1, 1024 * 1024 + 1], [5, 5]] as const) {
    expect(crc(data, a, z)).toBe(crc32js(data, a, z));
  }
});
