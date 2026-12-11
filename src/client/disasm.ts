// Loads the disassembler (fa_disasm.wasm) the first time the Disassembly panel opens; nothing is fetched before.
import type { Arch } from '../view/disasm';
import { ARCH_ID } from '../view/disasm';

interface DisasmExports {
  memory: WebAssembly.Memory;
  buffer(): number;
  out_buffer(): number;
  buffer_size(): number;
  decode(arch: number, len: number, addr: bigint, max: number): number;
}

/** Decodes up to `max` instructions of `code`, the first at `addr`; one text line per instruction. */
export type Decode = (arch: Arch, code: Uint8Array, addr: number, max: number) => string;

export function decoderFrom(instance: WebAssembly.Instance): Decode {
  const ex = instance.exports as unknown as DisasmExports;
  const size = ex.buffer_size();
  return (arch, code, addr, max) => {
    const n = Math.min(code.length, size);
    new Uint8Array(ex.memory.buffer, ex.buffer(), n).set(code.subarray(0, n));
    const len = ex.decode(ARCH_ID[arch], n, BigInt(addr), max);
    return new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.out_buffer(), len));
  };
}

let mod: Promise<Decode> | null = null;

/** The decoder, fetched once; a failed fetch can be tried again. */
export function loadDecoder(url: string | URL = new URL('fa_disasm.wasm', import.meta.url)): Promise<Decode> {
  mod ??= (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fa_disasm.wasm: ${res.status}`);
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer());
    return decoderFrom(instance);
  })().catch((e: unknown) => {
    mod = null;
    throw e;
  });
  return mod;
}
