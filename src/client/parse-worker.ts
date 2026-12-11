// Parses off the main thread so large files never freeze the page. The bytes go back to
// the page as a transferred buffer (no copy), next to the field model and the archive listing.
import { archiveEntries } from '../core/archive';
import type { ArchiveEntry } from '../core/archive';
import { useCrc32, useInflate } from '../core/bytes';
import type { Lang } from '../core/i18n';
import type { Model } from '../core/model';
import { parseFile } from '../formats';
import { byteMap, entropySeries, graphWindow } from '../core/viz';
import type { ByteMap } from '../core/viz';
import { loadCore } from './wasm';
import { strings } from '../core/strings';
import type { Strings } from '../core/strings';

export interface ParseRequest {
  src: Blob | ArrayBuffer;
  lang: Lang;
}

export interface ParseResult {
  m: Model;
  buf: ArrayBuffer;
  entries: ArchiveEntry[] | null;
  viz: Viz;
}

/** Sent after the ParseResult, so the file shows before its strings are collected; null when they could not be. */
export interface StringsResult {
  strings: Strings | null;
}

/** Entropy graph (one point per `win` bytes) and byte map, computed here so the page only draws them. */
export interface Viz {
  ent: Float32Array;
  win: number;
  map: ByteMap;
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
    const win = graphWindow(b.length);
    const viz: Viz = { ent: entropySeries(b, win), win, map: byteMap(b) };
    // the bytes go to the page, so the strings are read from a copy, after the view is on its way;
    // without memory for the copy the file still opens, only without its strings
    let copy: Uint8Array | null = null;
    try {
      copy = b.slice();
    } catch {}
    const res: ParseResult = { m, buf: b.buffer as ArrayBuffer, entries: archiveEntries(m.fmt, b), viz };
    scope.postMessage(res, [res.buf, viz.ent.buffer, viz.map.cls.buffer, viz.map.ent.buffer]);
    let s: Strings | null = null;
    try {
      if (copy) s = strings(copy);
    } catch {}
    const out: StringsResult = { strings: s };
    scope.postMessage(out, s ? [s.o.buffer, s.n.buffer, s.w.buffer] : []);
  } catch (e) {
    scope.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
