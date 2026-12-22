// Parses off the main thread so large files never freeze the page. The bytes go back to
// the page as a transferred buffer (no copy), next to the field model and the archive listing.
import type { ArchiveEntry, EntryData } from '../core/listing';
import { unpack } from '../core/unpack';
import { useCrc32, useInflate } from '../core/bytes';
import type { Lang } from '../core/i18n';
import type { Model, Trait } from '../core/model';
import { listingOf, parse, parseFile } from './formats';
import { byteMap, entropySeries, graphWindow } from '../core/viz';
import type { ByteMap } from '../core/viz';
import { loadCore } from './wasm';
import { strings } from '../core/strings';
import type { Strings } from '../core/strings';

export interface ParseRequest {
  src: Blob | ArrayBuffer;
  lang: Lang;
  /** `src` are the bytes a model was shown for: parse them again and search all of them for embedded files, without the time cap. */
  scan?: true;
  /** `src` are the packed bytes of this archive entry: unpack them, then parse what comes out. */
  entry?: EntryData;
}

/** How far a full scan got; sent about every tenth of a second. */
export interface ScanProgress {
  done: number;
  total: number;
}

/** The findings of a full scan, in place of the model's. */
export interface ScanResult {
  traits: Trait[];
}

export interface ParseResult {
  m: Model;
  buf: ArrayBuffer;
  entries: ArchiveEntry[] | null;
  viz: Viz;
  /** Size of the file as opened; `buf` is longer for a compressed Blender file. */
  size: number;
  /** What was wrong while unpacking the entry. */
  warn?: string;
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

scope.onmessage = async ({ data: { src, lang, scan, entry } }) => {
  try {
    const [buf, c] = await Promise.all([src instanceof ArrayBuffer ? src : src.arrayBuffer(), core]);
    let file: Uint8Array = new Uint8Array(buf);
    let warn = '';
    if (entry) ({ b: file, warn } = await unpack(file, entry, lang));
    if (scan) {
      let next = 0;
      const tick = (done: number, total: number) => {
        if (performance.now() < next) return;
        next = performance.now() + 100;
        scope.postMessage({ done, total } satisfies ScanProgress);
      };
      const m = await parse(file, lang, { full: true, tick });
      const res: ScanResult = { traits: m.traits ?? [] };
      return scope.postMessage(res);
    }
    const { m, b } = await parseFile(file, lang);
    if (c) m.hashes = c.hashes(file);
    // archive listings inflate here too, with the WASM core and off the main thread
    const win = graphWindow(b.length);
    const entries = await listingOf(m.fmt, b);
    const viz: Viz = { ent: entropySeries(b, win), win, map: byteMap(b) };
    // the bytes go to the page, so the strings are read from a copy, after the view is on its way;
    // without memory for the copy the file still opens, only without its strings
    let copy: Uint8Array | null = null;
    try {
      copy = b.slice();
    } catch {}
    const res: ParseResult = { m, buf: b.buffer as ArrayBuffer, entries, viz, size: file.length, ...(warn ? { warn } : {}) };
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
