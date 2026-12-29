// Gets the bytes of one archive entry: the page cuts its ranges out of the archive, the parse worker unpacks and checks them.
import { adler32, concat, crc32, inflate, INFLATE_MAX, inflateJs } from './bytes';
import { locale, translator } from './i18n';
import type { Lang } from './i18n';
import { gunzip } from './listing';
import type { EntryData } from './listing';
import type { Decoder } from './lzma';

/** The decoders that are downloaded only for an entry that needs them, by their ID in a 7z archive. */
const LAZY: Record<string, () => Promise<Decoder>> = {
  '030401': async () => {
    const { unppmd7 } = await import('./ppmd');
    return (b, props, size, limit) => unppmd7(b, props, size, limit);
  },
  '040109': async () => {
    const { inflate64 } = await import('./inflate64');
    return (b, _, size, limit) => inflate64(b, limit);
  },
  '040202': async () => {
    const { unbzip2 } = await import('./bzip2');
    return (b, _, size, limit) => unbzip2(b, limit);
  },
};

/** Unpacks what gather() returned; `warn` says what is wrong with bytes that still came out. Throws, with a message for the person, when nothing did. */
export async function unpack(b: Uint8Array, x: EntryData, lang: Lang): Promise<{ b: Uint8Array; warn: string }> {
  const t = translator(lang);
  const num = (n: number) => n.toLocaleString(locale(lang));
  const damaged = t('The compressed data is damaged or cut short: only the part that could be unpacked is shown.', 'Sıkıştırılmış veri bozuk ya da kesik: yalnızca açılabilen kısım gösteriliyor.');
  const badCrc = t('Its CRC-32 does not match the one the archive has, so the data is damaged.', 'CRC-32 değeri arşivdekiyle uyuşmuyor; yani veri bozuk.');
  const tooBig = () => new Error(t('it unpacks to more than 64 MB, the most this page opens.', 'açılınca bu sayfanın açtığı en büyük boyut olan 64 MB’ı aşıyor.'));
  const noZstd = () => new Error(t('unpacking Zstandard needs the WebAssembly core, which did not load.', 'Zstandard verisini açmak için WebAssembly çekirdeği gerekiyor, ancak yüklenmedi.'));
  const after = (how: string, sum: string) => t(`The ${how} stream it is in is damaged or cut short after it, so its ${sum} could not be checked.`, `İçinde durduğu ${how} akışı sonrasında bozuk ya da kesik; bu yüzden ${sum} değeri denetlenemedi.`);
  let out = b;
  let warn = '';
  let skipped = x.unchecked;
  let wrong = false;
  // the checksum of the last member or block follows data past the limit, so it was compared with nothing
  const late = (r: { over: boolean; starts: number[] }) => r.over && !!x.part && x.part[0] + x.part[1] > r.starts.at(-2)!;
  if (x.codec === 'gzip') {
    const r = gunzip(b);
    if (r?.over && (!x.part || x.part[0] + x.part[1] > r.out.length)) throw tooBig();
    // past the limit the stream was left unread, which says nothing about damage
    if (r?.bad === 'crc') warn = badCrc;
    // only files that came out whole are listed for a tar
    else if (r?.bad && !r.over) warn = x.part ? after('gzip', 'CRC-32') : damaged;
    else if (r && late(r)) skipped = 'CRC-32';
    out = r?.out ?? new Uint8Array();
  } else if (x.codec === 'lzma') {
    const { uncode } = await import('./lzma');
    const full = x.full ?? x.size;
    const coders = x.coders ?? [];
    const more: Record<string, Decoder> = {};
    for (const [id] of coders) if (LAZY[id]) more[id] ??= await LAZY[id]();
    // gather() put the packed streams one after the other
    let p = 0;
    const streams = x.runs.map(([, n]) => b.subarray(p, (p += n)));
    const r = uncode(streams, coders, full, x.part ? x.part[0] + x.part[1] : full, INFLATE_MAX, more);
    if (!r) throw noZstd();
    if (r.over) throw tooBig();
    if (!r.end) warn = damaged;
    wrong = r.end && r.err;
    out = r.out;
  } else if (x.codec === 'xz') {
    const { unxz } = await import('./lzma');
    const r = unxz(b);
    const whole = !x.part || x.part[0] + x.part[1] <= r.out.length;
    if (r.over && (!x.part || !whole)) throw tooBig();
    if (r.no && !r.out.length) throw new Error(t(`its data went through a filter this page does not undo (${r.no}).`, `verisi bu sayfanın geri alamadığı bir filtreden geçirilmiş (${r.no}).`));
    if (r.wrong) warn = t(`Its ${r.wrong} does not match the one in the XZ data, so the data is damaged.`, `${r.wrong} değeri XZ verisindekiyle uyuşmuyor; yani veri bozuk.`);
    else if ((r.err || !r.end) && !r.over) warn = x.part && whole ? after('XZ', t('checksum', 'sağlama')) : damaged;
    // what follows the last stream may be another one with a damaged start; xz reports an error there too
    else if (!x.part && !r.over && r.used < b.length) warn = damaged;
    else if (x.crc === undefined) skipped = r.unchecked || (late(r) ? r.late : '');
    out = r.out;
  } else if (x.codec !== 'stored') {
    // zlib is deflate after 2 bytes; its Adler-32 is checked here, so that data with a wrong one still comes out
    const zlib = x.codec === 'zlib';
    const codec = x.codec === 'zstd' ? 'zstd' : 'deflate';
    let r = inflate(b, zlib ? 2 : 0, b.length, codec, INFLATE_MAX + 1);
    // the WASM core drops the last piece before the damage
    if (r?.err) r = inflateJs(b, zlib ? 2 : 0, b.length, codec, INFLATE_MAX + 1) ?? r;
    if (!r) throw noZstd();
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
  if (x.head && out.length) out = concat([Uint8Array.from(x.head), out], x.head.length + out.length);
  if (x.part) out = out.subarray(x.part[0], x.part[0] + x.part[1]);
  if (!out.length) throw new Error(t('its compressed data is damaged, and nothing could be unpacked.', 'sıkıştırılmış verisi bozuk, hiçbir kısmı açılamadı.'));
  const right = x.crc !== undefined && (x.size < 0 || out.length === x.size) && crc32(out, 0, out.length) === x.crc;
  // the damage is in another file of the stream, or in what only closes it
  if (right && (wrong || warn === damaged)) warn = t('The compressed data is damaged, but this file came out whole: its CRC-32 matches.', 'Sıkıştırılmış veri bozuk, ama bu dosya eksiksiz çıktı: CRC-32 değeri uyuşuyor.');
  if (!warn && x.size >= 0 && out.length !== x.size) warn = t(`The archive says ${num(x.size)} byte, but ${num(out.length)} byte came out.`, `Arşiv ${num(x.size)} byte diyor, ama ${num(out.length)} byte çıktı.`);
  if (!warn && x.crc !== undefined && !right) warn = badCrc;
  if (!warn && wrong) warn = t('A checksum inside its compressed data does not match, so the data is damaged.', 'Sıkıştırılmış verinin içindeki bir sağlama uyuşmuyor; yani veri bozuk.');
  if (!warn && x.torn) warn = t('The LZMA stream it is in is damaged or cut short and has no checksum, so nothing tells whether this file is whole.', 'İçinde durduğu LZMA akışı bozuk ya da kesik ve sağlaması yok; bu yüzden bu dosyanın sağlam olup olmadığı bilinemez.');
  if (!warn && skipped) warn = t(`The archive has a ${skipped} checksum for this data, which this page did not check.`, `Arşivde bu veri için ${skipped} sağlaması var; bu sayfa onu denetlemedi.`);
  // the caller transfers the whole buffer
  return { b: out.length === out.buffer.byteLength ? out : out.slice(), warn };
}
