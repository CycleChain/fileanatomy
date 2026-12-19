import { H2, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size } from '../core/model';

/** Directory entries mapped one by one; the rest of a longer tree is one field. */
const MAX_ENTRIES = 5_000;
/** Smallest entry: name length, a 1-byte name, flag and three 32-bit values. */
const MIN_ENTRY = 18;

/** Start of the directory tree, from the footer: the tree size counts the file count field too. */
const treeAt = (b: Uint8Array) => {
  if (b.length < 12) return -1;
  const r = reader(b, true);
  const size = r.u32(b.length - 8);
  return r.u32(b.length - 4) === b.length && size >= 4 && size <= b.length - 8 ? b.length - 8 - size : -1;
};

/**
 * No magic: the file data starts at byte 0. The footer must give the file length and a tree size that fits,
 * the file count must fit the tree, and the first entry must hold a printable name, a 0/1 flag and data inside the data region.
 */
export function fallout2datMatch(b: Uint8Array) {
  const s = treeAt(b);
  if (s < 0) return false;
  const r = reader(b, true);
  const end = b.length - 8;
  const n = r.u32(s);
  if (!n) return end - s === 4;
  if (n > (end - s - 4) / MIN_ENTRY) return false;
  const len = r.u32(s + 4);
  const q = s + 8 + len;
  if (!len || len > 255 || q + 13 > end) return false;
  for (let i = s + 8; i < q; i++) if (b[i]! < 0x20 || b[i]! > 0x7e) return false;
  const [flag, packed, off] = [b[q]!, r.u32(q + 5), r.u32(q + 9)];
  return flag <= 1 && off + packed <= s;
}

export function fallout2dat(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const s = treeAt(b);
  tour(b, B, s);
  if (s < 0) {
    // no usable footer: a cut archive or not a DAT2 file
    B.group(t('File data', 'Dosya verisi'));
    if (b.length) B.add(0, b.length, 'dat', t('Data', 'Veri'), by(b.length), t('The footer that locates the directory tree is missing or does not give the file length.', 'Dizin ağacını bulduran alt bilgi eksik ya da dosya uzunluğunu vermiyor.'));
    B.short(b.length);
    return;
  }
  const end = b.length - 8;
  const files: { name: string; z: boolean; o: number; n: number; u: number }[] = [];

  B.group(t('Directory tree', 'Dizin ağacı'));
  const count = r.u32(s);
  let p = B.add(s, 4, 'len', t('File count', 'Dosya sayısı'), t(`${count} files`, `${count} dosya`), t('Number of entries in the directory tree.', 'Dizin ağacındaki girdi sayısı.'));
  let k = 0;
  for (; k < count && k < MAX_ENTRIES && p + 4 <= end; k++) {
    const len = r.u32(p);
    p = B.add(p, 4, 'len', t('Name length', 'Ad uzunluğu'), by(len));
    if (p + len > end) B.bad(true);
    const nl = Math.min(len, end - p);
    const name = r.str(p, Math.min(nl, 256));
    if (nl) p = B.add(p, nl, 'str', t('File name', 'Dosya adı'), name, t('Path inside the archive, with backslashes between folders and no leading slash.', 'Arşiv içindeki yol; klasörler arasında ters eğik çizgi, başta eğik çizgi yok.'));
    if (p + 13 > end) break;
    const [flag, unp, packed, off] = [b[p]!, r.u32(p + 1), r.u32(p + 5), r.u32(p + 9)];
    p = B.add(p, 1, 'hdr', t('Compressed', 'Sıkıştırılmış'), flag === 1 ? t('1 (zlib)', '1 (zlib)') : flag === 0 ? t('0 (stored)', '0 (saklanmış)') : String(flag), t('1 when the file is a zlib stream, 0 when it is stored as is.', 'Dosya zlib akışıysa 1, olduğu gibi saklanmışsa 0.'));
    if (flag > 1) B.bad();
    p = B.add(p, 4, 'len', t('Unpacked size', 'Açılmış boyut'), by(unp), t('Size of the file once decompressed.', 'Dosyanın açıldıktan sonraki boyutu.'));
    p = B.add(p, 4, 'len', t('Packed size', 'Paketli boyut'), by(packed), t('Bytes the file takes in the data region; equals the unpacked size for stored files.', 'Dosyanın veri bölgesinde kapladığı byte; saklanmış dosyalarda açılmış boyuta eşittir.'));
    p = B.add(p, 4, 'len', t('Data offset', 'Veri ofseti'), hx(off), t('Where the file starts, from the start of the archive.', 'Dosyanın arşivin başından itibaren başladığı yer.'));
    if (off + packed > s) B.bad(off >= b.length);
    else files.push({ name, z: flag === 1, o: off, n: packed, u: unp });
  }
  if (p < end) B.add(p, end - p, 'dat', k < count ? t('More entries', 'Diğer girdiler') : t('Unknown', 'Bilinmeyen'), by(end - p), k < count ? t(`Only the first ${MAX_ENTRIES} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ENTRIES} girdi tek tek gösterilir.`) : t('Bytes inside the tree size that no entry uses.', 'Ağaç boyutunun içinde olup hiçbir girdinin kullanmadığı byte’lar.'));
  if (k < count && p + 4 > end) B.short(end);

  B.group(t('File data', 'Dosya verisi'));
  for (const f of files) {
    const label = `${f.name} · ${by(f.n)}`;
    if (!f.z || f.n < 6) {
      B.add(f.o, f.n, 'dat', f.z ? t('Compressed file', 'Sıkıştırılmış dosya') : t('Stored file', 'Saklanmış dosya'), label, t('File bytes exactly as extracted.', 'Dosyanın çıkarıldığı hâliyle byte’ları.'));
      continue;
    }
    const [cmf, flg] = [b[f.o]!, b[f.o + 1]!];
    B.add(f.o, 1, 'hdr', t('zlib CMF', 'zlib CMF'), `${hx(cmf)}: ${(cmf & 15) === 8 ? 'deflate' : t(`method ${cmf & 15}`, `yöntem ${cmf & 15}`)}, ${1 << ((cmf >> 4) + 8 - 10)} KiB ${t('window', 'pencere')}`, t(`Start of the zlib stream of ${f.name}: compression method and window size.`, `${f.name} zlib akışının başı: sıkıştırma yöntemi ve pencere boyutu.`));
    B.bits([
      { at: 0, w: 4, name: t('Method', 'Yöntem'), desc: t('8 is deflate.', '8 deflate’tir.') },
      { at: 4, w: 4, name: t('Window', 'Pencere'), desc: t('Base-2 logarithm of the window size minus 8.', 'Pencere boyutunun 2 tabanlı logaritmasının 8 eksiği.') },
    ]);
    const level = [t('fastest', 'en hızlı'), t('fast', 'hızlı'), t('default', 'varsayılan'), t('best', 'en iyi')][flg >> 6];
    B.add(f.o + 1, 1, 'hdr', t('zlib FLG', 'zlib FLG'), `${hx(flg)}: ${t(`level ${flg >> 6} (${level})`, `seviye ${flg >> 6} (${level})`)}, ${flg & 0x20 ? t('preset dictionary', 'hazır sözlük') : t('no dictionary', 'sözlük yok')}`, t('Check bits make CMF·256 + FLG a multiple of 31.', 'Denetim bitleri CMF·256 + FLG değerini 31’in katı yapar.'));
    B.bits([
      { at: 0, w: 5, name: t('Check bits', 'Denetim bitleri') },
      { at: 5, name: t('Preset dictionary', 'Hazır sözlük') },
      { at: 6, w: 2, name: t('Level', 'Seviye') },
    ]);
    if (((cmf << 8) | flg) % 31) B.bad();
    B.add(f.o + 2, f.n - 6, 'dat', t('Deflate data', 'Deflate verisi'), t(`${by(f.n - 6)}, unpacks to ${by(f.u)}`, `${by(f.n - 6)}; ${by(f.u)} olarak açılır`), t('The compressed file body.', 'Sıkıştırılmış dosya gövdesi.'));
    B.add(f.o + f.n - 4, 4, 'chk', t('Adler-32', 'Adler-32'), hx(reader(b, false).u32(f.o + f.n - 4)), t('Big-endian checksum of the unpacked bytes that ends every zlib stream.', 'Her zlib akışını bitiren, açılmış byte’ların big-endian sağlama değeri.'));
  }
  // bytes no entry points to; the earliest-offset field wins where entries overlap
  const used = files.map((f) => [f.o, f.o + f.n]).sort((a, c) => a[0]! - c[0]!);
  let q = 0;
  for (const [a, z] of [...used, [s, s]]) {
    if (a! > q) B.add(q, a! - q, 'dat', t('Unreferenced data', 'Başvurulmamış veri'), by(a! - q), t('Bytes in the data region that no directory entry points to.', 'Veri bölgesinde hiçbir dizin girdisinin işaret etmediği byte’lar.'));
    q = Math.max(q, z!);
  }

  B.group(t('Footer', 'Alt bilgi'));
  B.add(end, 4, 'len', t('Tree size', 'Ağaç boyutu'), by(end - s), t('Size of the directory tree including the file count; the tree starts this many bytes before the footer.', 'Dosya sayısı dahil dizin ağacının boyutu; ağaç alt bilgiden bu kadar byte önce başlar.'));
  B.add(end + 4, 4, 'len', t('Archive size', 'Arşiv boyutu'), `${by(b.length)} · ${t('matches the file', 'dosyayla eşleşiyor')}`, t('Total size of the .dat file; readers find the tree from it.', '.dat dosyasının toplam boyutu; okuyucular ağacı buradan bulur.'));
}

/** The read-order tour: the footer, the tree it locates, the first entry field by field, the other entries, then the first file’s data. */
function tour(b: Uint8Array, B: Builder, s: number) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const end = len - 8;
  if (len < 12) return void (len && B.step(0, len, t(`The file is only ${size(t, len)} long; the footer alone needs 8 and the file count 4 more, so there is no directory tree to read.`, `Dosya yalnızca ${size(t, len)}; alt bilgi tek başına 8, dosya sayısı da 4 byte daha ister, okunacak dizin ağacı yok.`)));
  const total = r.u32(end + 4);
  const tree = r.u32(end);
  if (total !== len) return B.step(end + 4, 4, t(`Start at the end: the last 4 bytes give the archive size, ${size(t, total)}, but the file is ${size(t, len)} long. The file is cut, has bytes added or a damaged footer. Some readers accept extra bytes in front and count data offsets from the file length minus this size; this walk needs the two to match, so it stops here.`, `Sondan başla: son 4 byte arşiv boyutunu verir, ${size(t, total)}; ama dosya ${size(t, len)}. Dosya kesik, byte eklenmiş ya da alt bilgisi bozuk. Bazı okuyucular baştaki fazla byte’ları kabul edip veri ofsetlerini dosya uzunluğu eksi bu boyuttan sayar; bu okuma ikisinin eşit olmasını ister, bu yüzden burada durur.`));
  B.step(end + 4, 4, t(`Start at the end: the last 4 bytes give the archive size, ${size(t, len)}, which matches the file length.`, `Sondan başla: son 4 byte arşiv boyutunu verir, ${size(t, len)}; bu dosya uzunluğuyla eşleşir.`));
  if (s < 0) return B.step(end, 4, t(`The 4 bytes before them give the tree size, ${size(t, tree)}. It must be at least 4, for the file count, and at most ${size(t, end)}, the bytes before the footer, so it does not locate a tree.`, `Onlardan önceki 4 byte ağaç boyutunu verir, ${size(t, tree)}. Bu değer dosya sayısı için en az 4, alt bilgiden önceki byte’lar kadar da en çok ${size(t, end)} olmalı; bu yüzden bir ağaç göstermez.`));
  B.step(end, 4, t(`The 4 bytes before them give the tree size, ${size(t, tree)}, which counts the file count field too. So the directory tree starts at ${len} − 8 − ${tree} = ${hx(s)}.`, `Onlardan önceki 4 byte, dosya sayısı dahil ağaç boyutunu verir: ${size(t, tree)}. Dizin ağacı ${len} − 8 − ${tree} = ${hx(s)} konumunda başlar.`));
  const count = r.u32(s);
  if (!count) return B.step(s, 4, t(`Read the file count at ${hx(s)}: 0, so the archive holds no files.`, `${hx(s)} konumundaki dosya sayısını oku: 0; arşivde dosya yok.`)
    + (tree > 4 ? t(` The other ${size(t, tree - 4)} of the tree belong to no entry.`, ` Ağacın kalan ${size(t, tree - 4)}’ı hiçbir girdiye ait değil.`) : ''));
  B.step(s, 4, t(`Read the file count at ${hx(s)}: ${count}. Each entry is a name length, the name, a compressed flag, the unpacked size, the packed size and the data offset.`, `${hx(s)} konumundaki dosya sayısını oku: ${count}. Her girdi bir ad uzunluğu, ad, sıkıştırma bayrağı, açılmış boyut, paketli boyut ve veri ofsetinden oluşur.`));
  // a cut entry: name the bytes that are left, or the footer when none are
  const cut = (o: number, en: string, tr: string) => B.step(o < end ? o : end, o < end ? end - o : 8, t(`${en} The tree ends at the footer at ${hx(end)}, so the entry is cut.`, `${tr} Ağaç ${hx(end)} konumundaki alt bilgide biter; girdi kesik.`));
  const p = s + 4;
  if (p + 4 > end) return cut(p, `The first entry at ${hx(p)} needs 4 bytes for its name length.`, `${hx(p)} konumundaki ilk girdi, ad uzunluğu için 4 byte ister.`);
  const nl = r.u32(p);
  const q = p + 4 + nl;
  B.step(p, 4, t(`Read the first entry at ${hx(p)}: the name length, ${size(t, nl)}`, `${hx(p)} konumundaki ilk girdiyi oku: ad uzunluğu ${size(t, nl)}`) + (nl ? '.' : t(', so the name is empty.', '; ad boş.')));
  if (q > end) return cut(p + 4, `The name would run to ${hx(q)}.`, `Ad ${hx(q)} konumuna kadar sürerdi.`);
  const name = r.str(p + 4, Math.min(nl, 64)) + (nl > 64 ? '…' : '');
  if (nl) B.step(p + 4, nl, t(`Read the name: “${name}”`, `Adı oku: “${name}”`) + (b.subarray(p + 4, q).includes(0x5c) ? t(', a path with backslashes between folders.', '; klasörler arasında ters eğik çizgi olan bir yol.') : t(', with no backslash, so no folder.', '; ters eğik çizgi yok, yani klasör de yok.')));
  if (q + 13 > end) return cut(q, `The compressed flag and the three 4-byte values need 13 bytes from ${hx(q)}.`, `Sıkıştırma bayrağı ve üç 4 byte’lık değer ${hx(q)} konumundan itibaren 13 byte ister.`);
  const [flag, unp, packed, off] = [b[q]!, r.u32(q + 1), r.u32(q + 5), r.u32(q + 9)];
  B.step(q, 1, t(`The compressed flag is ${flag}`, `Sıkıştırma bayrağı ${flag}`) + (flag === 1 ? t(': the file is a zlib stream.', ': dosya bir zlib akışı.') : flag === 0 ? t(': the file is stored as it is.', ': dosya olduğu gibi saklanmış.') : t(', neither 0 (stored) nor 1 (zlib).', '; ne 0 (saklanmış) ne 1 (zlib).')));
  B.step(q + 1, 8, t(`Unpacked size ${size(t, unp)}, packed size ${size(t, packed)}`, `Açılmış boyut ${size(t, unp)}, paketli boyut ${size(t, packed)}`)
    + (flag === 0 && unp !== packed ? t('; a stored file should have the two equal.', '; saklanmış bir dosyada ikisi eşit olmalı.') : '.'));
  const inside = off + packed <= s;
  B.step(q + 9, 4, t(`The data offset is ${hx(off)}, from the start of the archive`, `Arşivin başından sayılan veri ofseti ${hx(off)}`)
    + (!packed ? t(': with a packed size of 0 there is no data to read.', ': paketli boyut 0 olduğu için okunacak veri yok.')
      : inside ? t(`: the file runs from ${hx(off)} to ${hx(off + packed)}.`, `: dosya ${hx(off)} ile ${hx(off + packed)} arasını kaplar.`)
      : t(`, but ${hx(off)} + ${packed} = ${hx(off + packed)} runs past the start of the tree at ${hx(s)}: the data is not in the data region.`, `; ama ${hx(off)} + ${packed} = ${hx(off + packed)} değeri ${hx(s)} konumundaki ağacın başını aşıyor: veri, veri bölgesinde değil.`)));

  // the other entries, bounded like the field map
  let e = q + 13;
  let k = 1;
  let z = 0;
  for (; k < count && k < MAX_ENTRIES; k++) {
    const n = e + 4 <= end ? r.u32(e) : end;
    if (e + 17 + n > end) break;
    if (b[e + 4 + n] === 1) z++;
    e += 17 + n;
  }
  const a = q + 13;
  const left = end - e;
  const [it, bu] = k <= 2 ? ['It', 'Bu girdi'] : ['The last one', 'Sonuncusu'];
  const rest = k === count
    ? (left ? t(` ${it} ends at ${hx(e)}; the ${size(t, left)} after it, up to the footer, belong to no entry.`, ` ${bu} ${hx(e)} konumunda biter; ondan sonra alt bilgiye kadar kalan ${size(t, left)} hiçbir girdiye ait değil.`)
      : t(` ${it} ends at ${hx(end)}, right at the footer: the whole tree has been read.`, ` ${bu} ${hx(end)} konumunda, tam alt bilgide biter: ağacın tamamı okundu.`))
    : k === MAX_ENTRIES ? t(` This walk stops after ${MAX_ENTRIES} entries, at ${hx(e)}.`, ` Bu okuma ${MAX_ENTRIES} girdiden sonra, ${hx(e)} konumunda durur.`)
    : t(` Entry ${k + 1} at ${hx(e)} does not fit before the footer at ${hx(end)}: the tree is too short for the count, and ${count - k} of the ${count} entries ${count - k === 1 ? 'is' : 'are'} missing.`, ` ${hx(e)} konumundaki ${k + 1}. girdi ${hx(end)} konumundaki alt bilgiden önce sığmıyor: ağaç bu sayı için kısa, ${count} girdiden ${count - k} tanesi eksik.`);
  if (k > 1) B.step(a, e - a, (k === 2 ? t('Read the second entry the same way.', 'İkinci girdiyi aynı şekilde oku.')
    : t(`Read the other ${k - 1} entries the same way; ${z === 1 ? 'one of them is zlib' : z ? `${z} of them are zlib` : 'none of them is zlib'}.`, `Kalan ${k - 1} girdiyi aynı şekilde oku; ${z ? `${z} tanesi zlib` : 'hiçbiri zlib değil'}.`)) + rest);
  else if (count > 1 || left) B.step(a < end ? a : end, a < end ? end - a : 8, ((count > 1 ? '' : t('That is the only entry.', 'Tek girdi bu.')) + rest).trim());

  if (!packed || !inside) return;
  const open = nl ? t(`To open “${name}”, jump to ${hx(off)}`, `“${name}” dosyasını açmak için ${hx(off)} konumuna atla`) : t(`To open the unnamed file, jump to ${hx(off)}`, `Adsız dosyayı açmak için ${hx(off)} konumuna atla`);
  if (flag !== 1 || packed < 7) return B.step(off, packed, open + (flag === 0 ? t(` and read its ${size(t, packed)} exactly as they are.`, ` ve ${size(t, packed)}’ını olduğu gibi oku.`)
    : flag === 1 ? t(`: its ${size(t, packed)} are too few for a zlib stream, which needs a 2-byte header, deflate data and a 4-byte Adler-32.`, `: ${size(t, packed)}’ı bir zlib akışı için az; zlib 2 byte’lık bir başlık, deflate verisi ve 4 byte’lık bir Adler-32 ister.`)
    : t(`: with a flag of ${flag} the format does not say how to read its ${size(t, packed)}.`, `: ${flag} bayrağıyla format ${size(t, packed)}’ın nasıl okunacağını söylemez.`)));
  const [cmf, flg] = [b[off]!, b[off + 1]!];
  const v = cmf * 256 + flg;
  const adler = reader(b, false).u32(off + packed - 4);
  B.step(off, 2, open + t(`: the zlib header ${H2[cmf]} ${H2[flg]} gives method ${cmf & 15}`, `: zlib başlığı ${H2[cmf]} ${H2[flg]}: yöntem ${cmf & 15}`)
    + ((cmf & 15) === 8 ? t(' (deflate)', ' (deflate)') : t(', not 8 (deflate)', '; 8 (deflate) değil'))
    + (v % 31 ? t(`, and ${hx(cmf)} × 256 + ${hx(flg)} = ${v} is not a multiple of 31, so the header is damaged.`, `; ${hx(cmf)} × 256 + ${hx(flg)} = ${v} değeri 31’in katı değil, başlık bozuk.`)
      : t(`, and ${hx(cmf)} × 256 + ${hx(flg)} = ${v} = 31 × ${v / 31}, as zlib requires.`, `; ${hx(cmf)} × 256 + ${hx(flg)} = ${v} = 31 × ${v / 31}, zlib’in istediği gibi.`))
    + ((cmf & 15) !== 8 || v % 31 ? t(' RFC 1950 tells a decompressor to reject such a header, so there is nothing to inflate.', ' RFC 1950 açıcının böyle bir başlığı reddetmesini ister; açılacak veri yok.') : ''));
  if ((cmf & 15) !== 8 || v % 31) return;
  if (flg & 0x20) return B.step(off + 2, packed - 6, t(`FLG sets the preset dictionary bit, so the first 4 of the next ${size(t, packed - 6)} are a dictionary id; inflating needs that dictionary, and the format has no place for one.`, `FLG hazır sözlük bitini açık tutuyor; sonraki ${size(t, packed - 6)}’ın ilk 4’ü bir sözlük kimliği. Açmak için o sözlük gerekir, formatta ise ona yer yok.`));
  B.step(off + 2, packed - 6, t(`Inflate the ${size(t, packed - 6)} of deflate data; they should unpack to ${size(t, unp)}.`, `${size(t, packed - 6)} deflate verisini aç; ${size(t, unp)} olarak açılmaları gerekir.`));
  B.step(off + packed - 4, 4, t(`The stream ends with the big-endian Adler-32 ${hx(adler)}, the checksum of the unpacked bytes.`, `Akış, açılmış byte’ların sağlama değeri olan big-endian Adler-32 ${hx(adler)} ile biter.`));
}
