// Presets: other variants of a format's sample, listed in samples/<key>/presets.json, one tab each.

export interface Preset {
  id: string;
  /** Path under samples/<key>/. */
  file: string;
  en: string;
  tr: string;
  note_en?: string;
  note_tr?: string;
}

const ID = /^[\w-]+$/;
/** Relative segments that cannot climb: no "." or "..", no leading slash, scheme, backslash or escapes. */
const PATH = /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/;

export const safePath = (p: string) => PATH.test(p);

/** The entries of a presets.json, checked; a bad entry throws so the build stops on it. */
export function presetsOf(raw: unknown, key: string): Preset[] {
  if (!Array.isArray(raw)) throw new Error(`${key}/presets.json: not a list`);
  const ids = new Set<string>();
  return raw.map((p: Partial<Preset>, i) => {
    const where = `${key}/presets.json[${i}]`;
    if (typeof p?.id !== 'string' || !ID.test(p.id) || ids.has(p.id)) throw new Error(`${where}: bad or repeated id`);
    if (typeof p.file !== 'string' || !safePath(p.file)) throw new Error(`${where}: file must be a path inside samples/${key}/`);
    if (typeof p.en !== 'string' || typeof p.tr !== 'string' || !p.en || !p.tr) throw new Error(`${where}: needs en and tr labels`);
    for (const n of [p.note_en, p.note_tr]) if (n !== undefined && typeof n !== 'string') throw new Error(`${where}: notes must be text`);
    ids.add(p.id);
    return { id: p.id, file: p.file, en: p.en, tr: p.tr, note_en: p.note_en, note_tr: p.note_tr };
  });
}

/** A compare query value: a sample path under the site's samples/, resolved against the site root; null for anything else. */
export function sampleUrl(v: string | null, root: URL): URL | null {
  return v && v.startsWith('samples/') && safePath(v) ? new URL(v, root) : null;
}
