// The registry as the parse worker uses it: a format's parser is downloaded when a file needs it, its own and
// those of the files found inside it. Gives the same models as the registry in src/formats, only asynchronously.
import { MAGIC } from '../core/carve';
import type { Carvable, CarveOptions } from '../core/carve';
import type { Lang } from '../core/i18n';
import { listing } from '../core/listing';
import type { Model } from '../core/model';
import { detectIn, KINDS } from '../formats/kinds';
import type { FormatKey } from '../formats/kinds';
import { LISTINGS, LOAD } from '../formats/load';
import type { Parser } from '../formats/load';
import { fields, findFiles, tell, unwrap } from '../formats/parse';

const loaded = new Map<FormatKey, Parser>();
/** Formats asked for while their parser was not here yet. */
const missing = new Set<FormatKey>();

const FORMATS: Carvable[] = KINDS.map((k) => ({
  ...k,
  parser: (b, B) => {
    const p = loaded.get(k.key);
    if (p) return p(b, B);
    missing.add(k.key);
    throw new Error('Parser not loaded');
  },
}));

async function load(key: FormatKey) {
  if (!loaded.has(key)) loaded.set(key, await LOAD[key]());
}

export async function parse(b: Uint8Array, lang: Lang, scan: CarveOptions = {}): Promise<Model> {
  const { format } = detectIn(KINDS, b);
  if (format) await load(format.key);
  const m = fields(FORMATS, b, lang);
  const own = m.traits;
  // a full scan may take long and runs once, so every parser it can ask for comes first
  if (scan.full) await Promise.all([...new Set(MAGIC.map(([k]) => k as FormatKey))].map(load));
  // otherwise the search names the formats it found a signature of, and runs again with their parsers
  for (;;) {
    missing.clear();
    if (own) m.traits = own;
    else delete m.traits;
    findFiles(m, FORMATS, b, lang, scan);
    if (!missing.size) return m;
    const got = await Promise.allSettled([...missing].map(load));
    // a parser that did not arrive: the file still opens, and the search is marked unfinished, which offers to run it again
    if (got.some((r) => r.status === 'rejected')) {
      m.scan = { done: 0, total: b.length };
      return m;
    }
  }
}

export async function parseFile(b: Uint8Array, lang: Lang): Promise<{ m: Model; b: Uint8Array }> {
  const file = unwrap(b, lang);
  const m = await parse(file.b, lang);
  tell(m, file);
  return { m, b: file.b };
}

/** The archive's entries, or null for formats that are not archives. */
export const listingOf = async (fmt: string, b: Uint8Array) => (LISTINGS[fmt] ? (await LISTINGS[fmt]())(b) : listing(fmt, b));
