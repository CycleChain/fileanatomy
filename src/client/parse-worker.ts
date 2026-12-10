// Parses off the main thread so large files never freeze the page. The bytes go back to
// the page as a transferred buffer (no copy), next to the field model.
import { useCrc32 } from '../core/bytes';
import type { Lang } from '../core/i18n';
import { parse } from '../formats';
import { loadCrc32 } from './wasm';

export interface ParseRequest {
  src: Blob | ArrayBuffer;
  lang: Lang;
}

const ready = loadCrc32(new URL('fa_core.wasm', import.meta.url)).then((fn) => {
  if (fn) useCrc32(fn);
});

const scope = self as unknown as { onmessage: (e: MessageEvent<ParseRequest>) => void; postMessage(m: unknown, transfer?: Transferable[]): void };

scope.onmessage = async ({ data: { src, lang } }) => {
  try {
    const [buf] = await Promise.all([src instanceof ArrayBuffer ? src : src.arrayBuffer(), ready]);
    const m = parse(new Uint8Array(buf), lang);
    scope.postMessage({ m, buf }, [buf]);
  } catch (e) {
    scope.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
