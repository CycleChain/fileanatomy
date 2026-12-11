// Parses off the main thread so large files never freeze the page. The bytes go back to
// the page as a transferred buffer (no copy), next to the field model and the archive listing.
import { archiveEntries } from '../core/archive';
import type { ArchiveEntry } from '../core/archive';
import { useCrc32, useInflate } from '../core/bytes';
import type { Lang } from '../core/i18n';
import type { Model } from '../core/model';
import { parseFile } from '../formats';
import { loadCore } from './wasm';

export interface ParseRequest {
  src: Blob | ArrayBuffer;
  lang: Lang;
}

export interface ParseResult {
  m: Model;
  buf: ArrayBuffer;
  entries: ArchiveEntry[] | null;
}

const core = loadCore(new URL('fa_core.wasm', import.meta.url)).then((c) => {
  if (c) {
    useCrc32(c.crc32);
    useInflate(c.inflate);
  }
  return c;
});

const scope = self as unknown as { onmessage: (e: MessageEvent<ParseRequest>) => void; postMessage(m: unknown, transfer?: Transferable[]): void };

scope.onmessage = async ({ data: { src, lang } }) => {
  try {
    const [buf, c] = await Promise.all([src instanceof ArrayBuffer ? src : src.arrayBuffer(), core]);
    const file = new Uint8Array(buf);
    const { m, b } = parseFile(file, lang);
    if (c) m.hashes = c.hashes(file);
    // archive listings inflate here too, with the WASM core and off the main thread
    const res: ParseResult = { m, buf: b.buffer as ArrayBuffer, entries: archiveEntries(m.fmt, b) };
    scope.postMessage(res, [res.buf]);
  } catch (e) {
    scope.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
