// Gets the bytes of one archive entry: the page cuts its ranges out of the archive, the parse worker unpacks and checks them.
import { adler32, crc32, inflate, INFLATE_MAX, inflateJs } from './bytes';
import { locale, translator } from './i18n';
import type { Lang } from './i18n';
import { gunzip } from './listing';
import type { EntryData } from './listing';

/** Unpacks what gather() returned; `warn` says what is wrong with bytes that still came out. Throws, with a message for the person, when nothing did. */
export function unpack(b: Uint8Array, x: EntryData, lang: Lang): { b: Uint8Array; warn: string } {
  const t = translator(lang);
  const num = (n: number) => n.toLocaleString(locale(lang));
  const damaged = t('The compressed data is damaged or cut short: only the part that could be unpacked is shown.', 'Sıkıştırılmış veri bozuk ya da kesik: yalnızca açılabilen kısım gösteriliyor.');
  const badCrc = t('Its CRC-32 does not match the one the archive has, so the data is damaged.', 'CRC-32 değeri arşivdekiyle uyuşmuyor; yani veri bozuk.');
  const tooBig = () => new Error(t('it unpacks to more than 64 MB, the most this page opens.', 'açılınca bu sayfanın açtığı en büyük boyut olan 64 MB’ı aşıyor.'));
  let out = b;
  let warn = '';
  if (x.codec === 'gzip') {
    const r = gunzip(b);
    if (r?.over && (!x.part || x.part[0] + x.part[1] > r.out.length)) throw tooBig();
    // past the limit the stream was left unread, which says nothing about damage
    if (r?.bad === 'crc') warn = badCrc;
    // only files that came out whole are listed for a tar
    else if (r?.bad && !r.over) warn = x.part ? t('The gzip stream it is in is damaged or cut short after it, so its CRC-32 could not be checked.', 'İçinde durduğu gzip akışı sonrasında bozuk ya da kesik; bu yüzden CRC-32 değeri denetlenemedi.') : damaged;
    out = r?.out ?? new Uint8Array();
  } else if (x.codec !== 'stored') {
    // zlib is deflate after 2 bytes; its Adler-32 is checked here, so that data with a wrong one still comes out
    const zlib = x.codec === 'zlib';
    const codec = x.codec === 'zstd' ? 'zstd' : 'deflate';
    let r = inflate(b, zlib ? 2 : 0, b.length, codec, INFLATE_MAX + 1);
    // the WASM core drops the last piece before the damage
    if (r?.err) r = inflateJs(b, zlib ? 2 : 0, b.length, codec, INFLATE_MAX + 1) ?? r;
    if (!r) throw new Error(t('unpacking Zstandard needs the WebAssembly core, which did not load.', 'Zstandard verisini açmak için WebAssembly çekirdeği gerekiyor, ancak yüklenmedi.'));
    if (r.out.length > INFLATE_MAX) throw tooBig();
    out = r.out;
    if (!r.end) warn = damaged;
    else if (zlib && adler32(out) !== b.subarray(2 + r.used, 6 + r.used).reduce((s, v) => s * 256 + v, 0)) warn = t('Its Adler-32 checksum does not match, so the data is damaged.', 'Adler-32 sağlaması uyuşmuyor; yani veri bozuk.');
  } else if (x.runs.some(([o]) => o < 0)) {
    out = new Uint8Array(x.runs.reduce((n, r) => n + r[1], 0));
    let [p, q] = [0, 0];
    for (const [o, n] of x.runs) {
      if (o >= 0) out.set(b.subarray(q, (q += n)), p);
      p += n;
    }
  }
  if (x.part) out = out.subarray(x.part[0], x.part[0] + x.part[1]);
  if (!out.length) throw new Error(t('its compressed data is damaged, and nothing could be unpacked.', 'sıkıştırılmış verisi bozuk, hiçbir kısmı açılamadı.'));
  if (!warn && x.size >= 0 && out.length !== x.size) warn = t(`The archive says ${num(x.size)} byte, but ${num(out.length)} byte came out.`, `Arşiv ${num(x.size)} byte diyor, ama ${num(out.length)} byte çıktı.`);
  if (!warn && x.crc !== undefined && crc32(out, 0, out.length) !== x.crc) warn = badCrc;
  // the caller transfers the whole buffer
  return { b: out.length === out.buffer.byteLength ? out : out.slice(), warn };
}
