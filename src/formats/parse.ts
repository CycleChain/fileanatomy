// Parsing with a given list of formats: the registry (index.ts) holds every parser, the browser's worker
// (client/formats.ts) only those a file needs.
import { at, inflate, INFLATE_MAX } from '../core/bytes';
import { locale, translator } from '../core/i18n';
import type { Lang } from '../core/i18n';
import { builder, MAX_FIELDS } from '../core/model';
import type { Model } from '../core/model';
import { carve } from '../core/carve';
import type { Carvable, CarveOptions } from '../core/carve';
import { detectIn } from './kinds';

/** The file's fields. Never throws: a parser that fails midway keeps the fields it found and reports why. */
export function fields(formats: Carvable[], b: Uint8Array, lang: Lang): Model {
  const t = translator(lang);
  const { name, format } = detectIn(formats, b);
  const B = builder(t);
  let err = '';
  if (!format) err = t('No parser for this format yet; bytes are shown raw.', 'Bu format için henüz ayrıştırıcı yok; byte’lar ham gösteriliyor.');
  else {
    try {
      format.parser(b, B);
    } catch (e) {
      err = t('Parsing stopped early: ', 'Ayrıştırma yarıda kaldı: ') + (e instanceof Error ? e.message : String(e));
    }
  }
  const { fields: list, groups, full, partial, short, soft, traits, tour, raster } = B.done(b);
  if (full && !err) err = partial || t(`Only the first ${MAX_FIELDS.toLocaleString('en-US')} fields are shown; the rest is marked unmapped.`, `Yalnızca ilk ${MAX_FIELDS.toLocaleString('tr-TR')} alan gösteriliyor; kalanı tanımsız işaretlendi.`);
  return { fmt: name === '?' ? t('Unknown', 'Tanınmadı') : name, err, fields: list, groups, ...(format ? {} : { raw: true as const }), full, ...(short === undefined ? {} : { short }), ...(soft ? { soft } : {}), ...(traits ? { traits } : {}), ...(tour ? { tour } : {}), ...(raster ? { raster } : {}) };
}

/** Adds the overlay, embedded files and installer markers to `m`: found in what the parser left unmapped, for every format. */
export function findFiles(m: Model, formats: Carvable[], b: Uint8Array, lang: Lang, scan: CarveOptions = {}) {
  const found = carve(m, b, formats, lang, translator(lang), scan);
  if (found.length) m.traits = [...(m.traits ?? []), ...found].slice(0, 96);
}

const ZSTD = '\x28\xb5\x2f\xfd';

/** The bytes to parse for a file as opened, with what to tell about them. */
export interface Opened {
  b: Uint8Array;
  note?: string;
  err?: string;
}

/**
 * A zstd-compressed .blend (Blender 3.0+ "Compress" option) is decompressed and the inner Blender file is
 * parsed and shown instead, so `b` is always the bytes the fields cover and the model keeps its invariant;
 * `note` says that offsets refer to the decompressed data.
 */
export function unwrap(b: Uint8Array, lang: Lang): Opened {
  if (!at(b, 0, ZSTD)) return { b };
  const t = translator(lang);
  // a short probe first, so a large zstd file that is not a .blend is not decompressed in full
  const probe = inflate(b, 0, b.length, 'zstd', 16);
  if (!probe) {
    const note = t('Zstandard-compressed data: looking inside needs the WebAssembly core, which did not load.', 'Zstandard ile sıkıştırılmış veri: içine bakmak için WebAssembly çekirdeği gerekiyor, ancak yüklenmedi.');
    return { b, note };
  }
  if (!at(probe.out, 0, 'BLENDER')) {
    const note = probe.out.length
      ? t('Zstandard-compressed data: only a compressed Blender file is opened and shown decompressed.', 'Zstandard ile sıkıştırılmış veri: yalnızca sıkıştırılmış Blender dosyaları açılıp gösterilir.')
      : t('Zstandard-compressed data that does not decompress: the stream is damaged or cut short.', 'Açılamayan Zstandard verisi: akış bozuk ya da kesik.');
    return { b, note };
  }
  const r = inflate(b, 0, b.length, 'zstd', INFLATE_MAX)!;
  const n = (x: number) => x.toLocaleString(locale(lang));
  const note = t(
    `Zstandard-compressed Blender file (${n(b.length)} byte): the ${n(r.out.length)} decompressed bytes are shown, and every offset refers to them.`,
    `Zstandard ile sıkıştırılmış Blender dosyası (${n(b.length)} byte): açılan ${n(r.out.length)} byte gösteriliyor, tüm ofsetler onlara göredir.`,
  );
  const err = r.end ? undefined : t('The zstd stream is damaged, cut short or larger than 64 MiB; only what decompressed is shown.', 'zstd akışı bozuk, kesik ya da 64 MiB’tan büyük; yalnızca açılabilen kısım gösteriliyor.');
  return { b: r.out, note, err };
}

/** Puts what unwrap() had to tell on the parsed model; the parser's own error stays. */
export function tell(m: Model, { note, err }: Opened) {
  if (note) m.note = note;
  if (err && !m.err) m.err = err;
}
