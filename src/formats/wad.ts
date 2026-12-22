import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Bit, Builder, Kind } from '../core/model';
import { size } from '../core/model';

/** Directory entries and lump records mapped one by one; the rest of a longer table or lump is one field. */
const MAX_ROWS = 20_000;
const MAX_RECORDS = 2_000;
/** Fields the lump records of a whole file may take, so that a WAD with many maps stays below the builder's cap. */
const MAX_RECORD_FIELDS = 100_000;
/** Largest directory offset (512 MB) and lump count believed when the directory lies past the end of the file; text after the magic reads as larger numbers. */
const FAR = 0x20000000;
const MANY = 65_536;
const HDR = 12;
const ENTRY = 16;

/** 'IWAD' or 'PWAD', then a directory that starts after the header; one past the end of the file is a cut WAD. */
export function wadMatch(b: Uint8Array) {
  if (b.length < HDR || !(at(b, 0, 'IWAD') || at(b, 0, 'PWAD'))) return false;
  const r = reader(b, true);
  const n = r.u32(4);
  const d = r.u32(8);
  return d >= HDR && (d + n * ENTRY <= b.length || (n > 0 && n <= MANY && d < FAR));
}

/** A NUL-padded 8-byte name; bytes outside printable ASCII show as '?'. */
const name8 = (b: Uint8Array, o: number) => {
  let s = '';
  for (let i = o; i < o + 8 && i < b.length && b[i] !== 0; i++) s += b[i]! >= 0x20 && b[i]! < 0x7f ? String.fromCharCode(b[i]!) : '?';
  return s;
};

/** The lumps of a Doom-format map, in the fixed order after its marker; Hexen adds BEHAVIOR. */
const MAP_LUMPS = ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS', 'NODES', 'SECTORS', 'REJECT', 'BLOCKMAP'];
/** Directory entries the tour walks one by one before it summarises the rest. */
const TOUR_ENTRIES = 12;

const s16 = (b: Uint8Array, o: number) => ((b[o]! | (b[o + 1]! << 8)) << 16) >> 16;

/** Value of a flags word: hex, then the names of the set bits. */
const flagVal = (x: number, bits: Bit[], t: T) => {
  const on = bits.filter((f) => x & (1 << f.at)).map((f) => f.name.toLowerCase());
  return `${hx(x)}: ${on.length ? on.join(', ') : t('none', 'yok')}`;
};

/** One column of a fixed-size lump record: size, kind, name, value from the column's offset, description, bits. */
type Col = [number, Kind, string, (o: number) => string, string?, Bit[]?];

export function wad(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const spans: [number, number][] = [];
  const add = (...a: Parameters<Builder['add']>) => (spans.push([a[0], Math.min(a[0] + a[1], b.length)]), B.add(...a));

  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));

  B.group(t('Header', 'Başlık'));
  if (b.length < 4) {
    B.step(0, len, t(`The file is only ${size(t, len)} long: a WAD starts with a 4-byte identification, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}: WAD 4 byte’lık bir tanımlamayla başlar, bu yüzden okunacak bir şey yok.`));
    return B.short(b.length), void add(0, b.length, 'sig', t('Identification', 'Tanımlama'), r.str(0, b.length));
  }
  const id = r.str(0, 4);
  B.step(0, 4, id === 'IWAD'
    ? t('Check the first 4 bytes: “IWAD”, a complete game data file that the engine loads first.', 'İlk 4 byte’ı denetle: “IWAD”, motorun önce yüklediği eksiksiz oyun verisi dosyası.')
    : id === 'PWAD'
      ? t('Check the first 4 bytes: “PWAD”, a patch WAD whose lumps replace or add to those of the IWAD loaded before it.', 'İlk 4 byte’ı denetle: “PWAD”, lump’ları kendinden önce yüklenen IWAD’ınkilerin yerine geçen ya da onlara eklenen bir yama WAD’ı.')
      : t(`Check the first 4 bytes: “${name8(b, 0).slice(0, 4)}”, neither IWAD nor PWAD, so this is not a WAD file.`, `İlk 4 byte’ı denetle: “${name8(b, 0).slice(0, 4)}”; ne IWAD ne PWAD, yani bu bir WAD dosyası değil.`));
  add(0, 4, 'sig', t('Identification', 'Tanımlama'), id === 'IWAD' ? t('IWAD (internal WAD)', 'IWAD (dahili WAD)') : id === 'PWAD' ? t('PWAD (patch WAD)', 'PWAD (yama WAD)') : id, t('IWAD marks a complete game data file that the engine loads first; PWAD a patch WAD whose lumps replace or add to it, such as user-made maps.', 'IWAD, motorun önce yüklediği eksiksiz oyun verisi dosyasını işaretler; PWAD ise lump’ları onun yerine geçen ya da ona eklenen yama WAD’ıdır, örneğin kullanıcı yapımı haritalar.'));
  const cut = (o: number, en: string, tr: string) => B.step(o, len - o, t(
    `The ${en} at ${hx(o)} needs 4 bytes, but only ${size(t, len - o)} are left: the header is cut, so no lump can be found.`,
    `${hx(o)} konumundaki ${tr} 4 byte ister, ama yalnızca ${size(t, len - o)} kaldı: başlık kesik, bu yüzden hiçbir lump bulunamaz.`,
  ));
  if (b.length < 8) return cut(4, 'lump count', 'lump sayısı'), B.short(b.length), void add(4, b.length - 4, 'len', t('Lump count', 'Lump sayısı'), '');
  const n = r.u32(4);
  B.step(4, 4, t(`Read the lump count at 0x4: ${num(n)}. The directory holds ${num(n)} × 16 = ${size(t, n * ENTRY)}.`, `0x4 konumundaki lump sayısını oku: ${num(n)}. Dizin ${num(n)} × 16 = ${size(t, n * ENTRY)} tutar.`));
  add(4, 4, 'len', t('Lump count', 'Lump sayısı'), t(`${n} lumps`, `${n} lump`), t('Number of 16-byte entries in the directory. Each entry names one lump, a block of data such as a map part, a graphic or a sound.', 'Dizindeki 16 byte’lık girdi sayısı. Her girdi bir lump’ı, yani harita parçası, grafik ya da ses gibi bir veri bloğunu adlandırır.'));
  if (b.length < HDR) return cut(8, 'directory offset', 'dizin ofseti'), B.short(b.length), void add(8, b.length - 8, 'len', t('Directory offset', 'Dizin ofseti'), '');
  const dir = r.u32(8);
  B.step(8, 4, t(`Read the directory offset at 0x8: ${hx(dir)}.`, `0x8 konumundaki dizin ofsetini oku: ${hx(dir)}.`) + (
    !n ? t(' With 0 lumps the directory is empty: there is nothing more to read.', ' Lump sayısı 0 olduğu için dizin boş: okunacak başka bir şey yok.')
    : dir < HDR ? t(' That points into the 12-byte header, where no directory can be: the file is damaged.', ' Bu, 12 byte’lık başlığın içini gösteriyor; orada dizin olamaz: dosya bozuk.')
    : dir >= len ? t(` That points to or past the end of the file at ${hx(len)}: there is no directory, so no lump can be found.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu ya da ötesini gösteriyor: dizin yok, bu yüzden hiçbir lump bulunamaz.`)
    : t(' Jump there first: lumps are found only through the directory.', ' Önce oraya atla: lump’lar yalnızca dizin üzerinden bulunur.') + (
      dir === HDR ? t(' It starts right after the header, so here the directory comes before the lumps.', ' Dizin başlığın hemen ardından başlıyor; bu dosyada lump’lardan önce geliyor.')
      : dir + n * ENTRY === len ? t(` ${hx(dir)} + ${num(n * ENTRY)} = ${hx(len)}, the end of the file: the directory comes last, after the lumps.`, ` ${hx(dir)} + ${num(n * ENTRY)} = ${hx(len)}, yani dosyanın sonu: dizin lump’lardan sonra, en sonda geliyor.`)
      : '')));
  add(8, 4, 'len', t('Directory offset', 'Dizin ofseti'), hx(dir), t('Where the directory starts, from the start of the file. It is usually after the lumps, but may come anywhere.', 'Dizinin dosya başından itibaren başladığı yer. Genellikle lump’lardan sonradır ama herhangi bir yerde olabilir.'));
  if (dir < HDR || dir > b.length) B.bad(dir > b.length);

  // the directory: entries that fit in the file, each (offset, size, name)
  const fit = dir >= HDR && dir < b.length ? Math.min(n, Math.floor((b.length - dir) / ENTRY)) : 0;
  if (dir >= HDR && fit < n) B.short(b.length);
  const ents = Array.from({ length: Math.min(fit, MAX_ROWS) }, (_, i) => {
    const p = dir + i * ENTRY;
    return { i, p, off: r.u32(p), size: r.u32(p + 4), name: name8(b, p + 8) };
  });
  const hexen = ents.some((e) => e.name === 'BEHAVIOR');

  // lumps that can be mapped: inside the file, clear of the header, the directory and earlier lumps; a lump shared by two entries is mapped once
  const dirEnd = dir + fit * ENTRY;
  const taken: [number, number][] = [[0, HDR], [dir, dirEnd]];
  const lumps = ents
    .filter((e) => e.size && e.off < b.length)
    .sort((a, c) => a.off - c.off)
    .filter((e) => {
      const z = Math.min(e.off + e.size, b.length);
      if (taken.some(([o, q]) => e.off < q && z > o)) return false;
      taken.push([e.off, z]);
      return true;
    });

  let room = MAX_RECORD_FIELDS;
  const recs = (lump: string, o: number, z: number, size: number, cols: Col[], broken?: (o: number, name: string) => boolean) => {
    const count = Math.floor((z - o) / size);
    const rows = Math.min(count, MAX_RECORDS, Math.floor(room / cols.length));
    room -= rows * cols.length;
    for (let i = 0; i < rows; i++) {
      let p = o + i * size;
      for (const [w, k, name, val, desc, bits] of cols) {
        p = add(p, w, k, name, val(p), desc ?? '');
        if (bits) B.bits(bits);
        if (broken?.(p - w, name)) B.bad();
      }
    }
    let p = o + rows * size;
    if (count > rows) p = add(p, (count - rows) * size, 'dat', t('More records', 'Diğer kayıtlar'), t(`${count - rows} records`, `${count - rows} kayıt`), rows
      ? t(`Only the first ${rows} records of ${lump} are mapped one by one.`, `${lump} lump’ının yalnızca ilk ${rows} kaydı tek tek gösterilir.`)
      : t(`The ${lump} records here are not mapped one by one: earlier lumps already reached the limit for one file.`, `Buradaki ${lump} kayıtları tek tek gösterilmez: önceki lump’lar tek dosya için konan sınıra ulaştı.`));
    if (p < z) add(p, z - p, 'dat', t('Partial record', 'Eksik kayıt'), by(z - p), t(`Bytes left over: the lump size is not a multiple of the ${size}-byte ${lump} record.`, `Artan byte’lar: lump boyutu ${size} byte’lık ${lump} kaydının katı değil.`));
  };
  const xy = (o: number) => `(${s16(b, o)}, ${s16(b, o + 2)})`;
  const tex = (o: number) => {
    const s = name8(b, o);
    return s === '-' ? t('- (none)', '- (yok)') : s;
  };
  const thingBits: Bit[] = [
    { at: 0, name: t('Skill 1-2', 'Zorluk 1-2'), desc: t('Present on the two easiest skill levels.', 'En kolay iki zorluk seviyesinde bulunur.') },
    { at: 1, name: t('Skill 3', 'Zorluk 3'), desc: t('Present on the middle skill level.', 'Orta zorluk seviyesinde bulunur.') },
    { at: 2, name: t('Skill 4-5', 'Zorluk 4-5'), desc: t('Present on the two hardest skill levels.', 'En zor iki zorluk seviyesinde bulunur.') },
    { at: 3, name: t('Ambush', 'Pusu'), desc: t('A monster that waits until it sees the player instead of waking at a sound.', 'Bir sesle uyanmak yerine oyuncuyu görene kadar bekleyen canavar.') },
    { at: 4, name: t('Multiplayer only', 'Yalnızca çok oyunculu'), desc: t('Not placed in single-player games.', 'Tek oyunculu oyunlarda yerleştirilmez.') },
    { at: 5, name: t('Not in deathmatch', 'Deathmatch’te yok'), desc: t('Boom extension.', 'Boom uzantısı.') },
    { at: 6, name: t('Not in co-op', 'Co-op’ta yok'), desc: t('Boom extension.', 'Boom uzantısı.') },
    { at: 7, name: t('Friendly', 'Dost'), desc: t('MBF extension: the monster fights on the player’s side.', 'MBF uzantısı: canavar oyuncunun yanında savaşır.') },
  ];
  const lineBits: Bit[] = [
    { at: 0, name: t('Impassable', 'Geçilmez'), desc: t('Nothing can cross the line.', 'Çizgiyi hiçbir şey geçemez.') },
    { at: 1, name: t('Blocks monsters', 'Canavarları engeller') },
    { at: 2, name: t('Two-sided', 'İki yüzlü'), desc: t('The line has a sector on both sides.', 'Çizginin iki yanında da bir sektör vardır.') },
    { at: 3, name: t('Upper unpegged', 'Üst sabitlenmemiş'), desc: t('The upper texture is drawn from the top down.', 'Üst doku yukarıdan aşağı çizilir.') },
    { at: 4, name: t('Lower unpegged', 'Alt sabitlenmemiş'), desc: t('The lower and middle textures are drawn from the bottom up.', 'Alt ve orta dokular aşağıdan yukarı çizilir.') },
    { at: 5, name: t('Secret', 'Gizli'), desc: t('Shown as a one-sided wall on the automap.', 'Otomatik haritada tek yüzlü duvar olarak görünür.') },
    { at: 6, name: t('Blocks sound', 'Sesi engeller') },
    { at: 7, name: t('Never on automap', 'Otomatik haritada hiç yok') },
    { at: 8, name: t('Always on automap', 'Otomatik haritada hep var') },
    { at: 9, name: t('Pass use', 'Kullanımı geçir'), desc: t('Boom extension: a use action passes through to lines behind.', 'Boom uzantısı: kullanma eylemi arkadaki çizgilere geçer.') },
  ];
  /** The number of vertices in the VERTEXES lump of the map a LINEDEFS entry belongs to, or Infinity when the map has none. */
  const vertices = (i: number) => {
    for (let j = i + 1; j < ents.length && MAP_LUMPS.includes(ents[j]!.name) && ents[j]!.name !== 'LINEDEFS'; j++) if (ents[j]!.name === 'VERTEXES') return Math.floor(ents[j]!.size / 4);
    for (let j = i - 1; j >= 0 && MAP_LUMPS.includes(ents[j]!.name) && ents[j]!.name !== 'LINEDEFS'; j--) if (ents[j]!.name === 'VERTEXES') return Math.floor(ents[j]!.size / 4);
    return Infinity;
  };
  const sidedef = (x: number) => (x === 0xffff ? t('none', 'yok') : String(x));

  if (n && dir >= HDR && dir < len) tour();

  /** The read order: the directory entry by entry, then the first map or the first lump with data, then every lump against the file. */
  function tour() {
    const ent = (i: number) => ents[i] ?? { i, p: dir + i * ENTRY, off: r.u32(dir + i * ENTRY), size: r.u32(dir + i * ENTRY + 4), name: name8(b, dir + i * ENTRY + 8) };
    const label = (s: string) => s || t('(no name)', '(adsız)');
    const name = (o: number) => tex(o) || t('(empty)', '(boş)');
    B.step(dir, fit < n ? len - dir : fit * ENTRY, fit < n
      ? t(`Read the directory: ${num(n)} entries of 16 bytes from ${hx(dir)}. Only ${num(fit)} fit before the end of the file at ${hx(len)}, so the directory is cut.`, `Dizini oku: ${hx(dir)} konumundan başlayan 16 byte’lık ${num(n)} girdi. Dosyanın ${hx(len)} konumundaki sonundan önce yalnızca ${num(fit)} tanesi sığıyor; dizin kesik.`)
      : t(`Read the directory in one go: ${num(n)} ${n === 1 ? 'entry' : 'entries'} × 16 bytes, from ${hx(dir)} to ${hx(dirEnd)}. Each gives a lump’s offset (4 bytes), size (4 bytes) and name (8 bytes, NUL-padded).`, `Dizini tek seferde oku: ${num(n)} girdi × 16 byte, ${hx(dir)} konumundan ${hx(dirEnd)} konumuna. Her girdi bir lump’ın ofsetini (4 byte), boyutunu (4 byte) ve adını (NUL ile doldurulmuş 8 byte) verir.`));
    if (!fit) return;

    const what = (i: number, e: ReturnType<typeof ent>) => {
      if (!e.size) {
        if (/^(E\dM\d|MAP\d\d)$/.test(e.name)) return t(`${e.name}, size 0: a map marker. The map’s lumps follow it in the directory.`, `${e.name}, boyut 0: harita işaretçisi. Haritanın lump’ları dizinde onu izler.`);
        const m = /^([A-Z]+)_(START|END)$/.exec(e.name);
        if (m) {
          const ns = { S: ['sprite', 'sprite'], F: ['flat', 'flat'], P: ['patch', 'patch'] }[m[1]![0]!] ?? [m[1]!, m[1]!];
          return m[2] === 'START'
            ? t(`${e.name}, size 0: a marker that opens the ${ns[0]} namespace.`, `${e.name}, boyut 0: ${ns[1]} ad alanını açan işaretçi.`)
            : t(`${e.name}, size 0: a marker that closes the ${ns[0]} namespace.`, `${e.name}, boyut 0: ${ns[1]} ad alanını kapatan işaretçi.`);
        }
        return t(`${label(e.name)}, size 0: a marker with no data.`, `${label(e.name)}, boyut 0: verisi olmayan işaretçi.`);
      }
      const end = e.off + e.size;
      let say = t(`${label(e.name)}: ${size(t, e.size)} at ${hx(e.off)}, up to ${hx(end)}.`, `${label(e.name)}: ${hx(e.off)} konumunda ${size(t, e.size)}, ${hx(end)} konumuna kadar.`);
      if (e.off >= len) return say + t(` That starts past the end of the file at ${hx(len)}: none of its bytes exist.`, ` Bu, dosyanın ${hx(len)} konumundaki sonundan sonra başlıyor: byte’larının hiçbiri yok.`);
      if (end > len) say += t(` The file ends at ${hx(len)}, so only ${size(t, len - e.off)} of it are there.`, ` Dosya ${hx(len)} konumunda bitiyor; lump’ın yalnızca ${size(t, len - e.off)} kadarı mevcut.`);
      if (e.off < HDR) say += t(' It overlaps the 12-byte header.', ' 12 byte’lık başlıkla çakışıyor.');
      if (e.off < dirEnd && end > dir) say += t(' It overlaps the directory.', ' Dizinle çakışıyor.');
      const j = ents.findIndex((x, k) => k !== i && x.size && x.off < Math.min(end, len) && x.off + x.size > e.off);
      if (j >= 0) {
        const x = ents[j]!;
        say += x.off === e.off && x.size === e.size
          ? t(` Entry ${j + 1}, ${label(x.name)}, names the same bytes.`, ` ${j + 1}. girdi (${label(x.name)}) aynı byte’ları gösteriyor.`)
          : t(` It shares bytes with entry ${j + 1}, ${label(x.name)}.`, ` ${j + 1}. girdiyle (${label(x.name)}) byte paylaşıyor.`);
      }
      return say;
    };
    const one = fit <= TOUR_ENTRIES + 2 ? fit : TOUR_ENTRIES;
    for (let i = 0; i < one; i++) {
      const e = ent(i);
      B.step(e.p, ENTRY, t(`Entry ${i + 1} at ${hx(e.p)}: `, `${hx(e.p)} konumundaki ${i + 1}. girdi: `) + what(i, e));
    }
    if (one < fit) {
      const top = Math.min(fit - 1, ents.length);
      const k = ents.slice(one, top).filter((x) => !x.size).length;
      const counts = top === fit - 1
        ? t(`: ${num(k)} markers and ${num(top - one - k)} lumps with data.`, `: ${num(k)} işaretçi ve ${num(top - one - k)} veri içeren lump.`)
        : t(`; of the first ${num(top - one)}, ${num(k)} are markers and ${num(top - one - k)} lumps with data.`, `; ilk ${num(top - one)} tanesinden ${num(k)} tanesi işaretçi, ${num(top - one - k)} tanesi veri içeren lump.`);
      if (fit - 1 > one) B.step(dir + one * ENTRY, (fit - 1 - one) * ENTRY, t(`Entries ${num(one + 1)} to ${num(fit - 1)} follow the same layout`, `${num(one + 1)}–${num(fit - 1)}. girdiler aynı düzende`) + counts);
      const e = ent(fit - 1);
      B.step(e.p, ENTRY, t(`Entry ${num(fit)} at ${hx(e.p)}, the last: `, `${hx(e.p)} konumundaki ${num(fit)}. girdi, sonuncusu: `) + what(fit - 1, e));
    }

    // the first map, lump by lump; otherwise the first lump with data
    const mi = ents.findIndex((e) => !e.size && /^(E\dM\d|MAP\d\d)$/.test(e.name));
    if (mi >= 0) {
      const block: typeof ents = [];
      for (let j = mi + 1; j < ents.length && j <= mi + MAP_LUMPS.length + 1 && (MAP_LUMPS.includes(ents[j]!.name) || ents[j]!.name === 'BEHAVIOR'); j++) block.push(ents[j]!);
      const names = block.map((e) => e.name);
      const missing = MAP_LUMPS.filter((x) => !names.includes(x));
      const doom = names.filter((x) => x !== 'BEHAVIOR');
      const inOrder = doom.every((x, k) => !k || MAP_LUMPS.indexOf(x) > MAP_LUMPS.indexOf(doom[k - 1]!));
      const placed = doom.every((x, k) => x === MAP_LUMPS[k]);
      const hx2 = names.includes('BEHAVIOR');
      const m = ents[mi]!;
      B.step(m.p, (block.length + 1) * ENTRY, t(
        `Load ${m.name}: the lumps after its marker belong to it, ${names.length ? names.join(', ') : 'none here'}. A Doom-format map has ten, found by position after the marker: ${MAP_LUMPS.join(', ')}.`,
        `${m.name} haritasını yükle: işaretçisinden sonraki lump’lar ona ait; ${names.length ? names.join(', ') : 'burada hiç yok'}. Doom biçimli bir harita, işaretçiden sonraki konumlarıyla bulunan on lump içerir: ${MAP_LUMPS.join(', ')}.`,
      ) + (missing.length ? t(` Missing here: ${missing.join(', ')}.`, ` Burada eksik olanlar: ${missing.join(', ')}.`) : '')
        + (!inOrder ? t(' The lumps here are not in that order.', ' Buradaki lump’lar bu sırada değil.') : '')
        + (doom.length && !placed ? t(' Some are not at their position, so a reader that counts positions from the marker would miss them; this page finds them by name.', ' Bazıları kendi konumunda değil; işaretçiden konum sayan bir okuyucu onları kaçırır, bu sayfa ise adlarıyla bulur.') : '')
        + (hx2 ? t(' BEHAVIOR marks the Hexen format, whose THINGS and LINEDEFS records are longer; this page does not decode those two.', ' BEHAVIOR Hexen biçimini işaretler; onun THINGS ve LINEDEFS kayıtları daha uzundur ve bu sayfa ikisini çözmez.') : ''));
      const get = (x: string) => block.find((e) => e.name === x);
      const cnt = (x: string, w: number) => {
        const e = get(x);
        return e ? Math.floor(Math.max(0, Math.min(e.off + e.size, len) - e.off) / w) : -1;
      };
      const vc = cnt('VERTEXES', 4);
      const sc = cnt('SECTORS', 26);
      const ref = (v: number, c: number, en: string, tr: string) => (c < 0 ? ['', ''] : v < c ? [` (of the ${num(c)} in ${en})`, ` (${tr} içindeki ${num(c)} taneden)`] : [`, but ${en} has only ${num(c)}: the reference is broken`, `; ama ${tr} içinde yalnızca ${num(c)} tane var: başvuru bozuk`]);
      const recs: [string, number, (at: string, k: string, one: boolean) => string, (at: string, k: string) => string, (o: number) => [string, string]][] = [
        ['VERTEXES', 4, (at, k, one) => `Read VERTEXES at ${at} before the lines, since lines refer to vertices by number: ${k} ${one ? 'vertex' : 'vertices'}.`, (at, k) => `Çizgiler köşelere numarayla başvurduğu için ${at} konumundaki VERTEXES’i çizgilerden önce oku: ${k} köşe.`, (o) => [`The first is ${xy(o)}.`, `İlki ${xy(o)}.`]],
        ['SECTORS', 26, (at, k, one) => `Read SECTORS at ${at}, since sides refer to sectors by number: ${k} ${one ? 'sector' : 'sectors'}.`, (at, k) => `Yan tanımları sektörlere numarayla başvurduğu için ${at} konumundaki SECTORS’ı oku: ${k} sektör.`, (o) => [
          `The first has floor ${s16(b, o)}, ceiling ${s16(b, o + 2)}, flats ${name(o + 4)} and ${name(o + 12)}, light ${s16(b, o + 20)}.`,
          `İlki: zemin ${s16(b, o)}, tavan ${s16(b, o + 2)}, dokular ${name(o + 4)} ve ${name(o + 12)}, ışık ${s16(b, o + 20)}.`]],
        ['SIDEDEFS', 30, (at, k, one) => `Read SIDEDEFS at ${at}: ${k} ${one ? 'sidedef' : 'sidedefs'}.`, (at, k) => `${at} konumundaki SIDEDEFS’i oku: ${k} yan tanımı.`, (o) => {
          const s = r.u16(o + 28);
          const [re, rt] = ref(s, sc, 'SECTORS', 'SECTORS');
          return [`The first has textures upper ${name(o + 4)}, lower ${name(o + 12)}, middle ${name(o + 20)}, and faces sector ${s}${re}.`, `İlkinin dokuları: üst ${name(o + 4)}, alt ${name(o + 12)}, orta ${name(o + 20)}; ${s} numaralı sektöre bakıyor${rt}.`];
        }],
        ['LINEDEFS', 14, (at, k, one) => `Read LINEDEFS at ${at}: ${k} ${one ? 'linedef' : 'linedefs'}.`, (at, k) => `${at} konumundaki LINEDEFS’i oku: ${k} çizgi.`, (o) => {
          const [v1, v2] = [r.u16(o), r.u16(o + 2)];
          const [re, rt] = ref(Math.max(v1, v2), vc, 'VERTEXES', 'VERTEXES');
          return [`The first runs from vertex ${v1} to ${v2}${re}, with right sidedef ${sidedef(r.u16(o + 10))} and left ${sidedef(r.u16(o + 12))}.`, `İlki ${v1} numaralı köşeden ${v2} numaralı köşeye gider${rt}; sağ yan tanımı ${sidedef(r.u16(o + 10))}, sol ${sidedef(r.u16(o + 12))}.`];
        }],
        ['THINGS', 10, (at, k, one) => `Read THINGS at ${at} last, once the map geometry exists: ${k} ${one ? 'thing' : 'things'}.`, (at, k) => `Harita geometrisi kurulunca en son ${at} konumundaki THINGS’i oku: ${k} nesne.`, (o) => {
          const k = r.u16(o + 6);
          const ty = k >= 1 && k <= 4 ? t(`${k} (player ${k} start)`, `${k} (oyuncu ${k} başlangıcı)`) : String(k);
          return [`The first is type ${ty} at ${xy(o)}, facing ${s16(b, o + 4)}°.`, `İlki, ${xy(o)} konumunda ${s16(b, o + 4)}° yöne bakan ${ty} türü.`];
        }],
      ];
      for (const [x, w, en, tr, first] of recs) {
        const e = get(x);
        if (!e || !e.size || e.off >= len || (hx2 && (x === 'THINGS' || x === 'LINEDEFS'))) continue;
        const k = Math.floor(e.size / w);
        const z = Math.min(e.off + e.size, len);
        const gone = z < e.off + e.size && k && e.off + w <= len ? t(` The file ends at ${hx(len)}: only ${num(Math.floor((z - e.off) / w))} of them are there.`, ` Dosya ${hx(len)} konumunda bitiyor: yalnızca ${num(Math.floor((z - e.off) / w))} tanesi mevcut.`) : '';
        const left = e.size % w ? t(` ${size(t, e.size % w)} are left over: the size is not a multiple of ${w} bytes.`, ` ${size(t, e.size % w)} artıyor: boyut ${w} byte’ın katı değil.`) : '';
        const head = t(en(hx(e.off), `${num(e.size)} / ${w} = ${num(k)}`, k === 1), tr(hx(e.off), `${num(e.size)} / ${w} = ${num(k)}`));
        if (!k || e.off + w > len) {
          B.step(e.off, Math.min(e.size, len - e.off), head + (k ? t(' The file ends before the first record is complete.', ' Dosya ilk kayıt tamamlanmadan bitiyor.') : t(` That is less than one ${w}-byte record.`, ` Bu, ${w} byte’lık bir kayıttan az.`)) + left);
          continue;
        }
        const [fe, ft] = first(e.off);
        B.step(e.off, w, head + ' ' + t(fe, ft) + left + gone);
      }
    } else {
      const i = ents.findIndex((e) => e.size && e.off < len);
      const e = ents[i];
      if (e && e.name === 'PLAYPAL') {
        const k = Math.floor(e.size / 768);
        const head = t(`Follow PLAYPAL to ${hx(e.off)}: palettes of 256 colours × 3 bytes = 768 bytes each, and ${num(e.size)} / 768 = ${num(k)}.`, `PLAYPAL’ı ${hx(e.off)} konumuna izle: paletler 256 renk × 3 byte = 768 byte; ${num(e.size)} / 768 = ${num(k)}.`)
          + (e.size % 768 ? t(` ${size(t, e.size % 768)} are left over.`, ` ${size(t, e.size % 768)} artıyor.`) : '');
        if (e.size < 3) B.step(e.off, e.size, head + t(' That is less than one 3-byte colour.', ' Bu, 3 byte’lık bir renkten az.'));
        else if (e.off + 3 > len) B.step(e.off, len - e.off, head + t(' The file ends before the first colour is complete.', ' Dosya ilk renk tamamlanmadan bitiyor.'));
        else {
          const c = [b[e.off]!, b[e.off + 1]!, b[e.off + 2]!];
          B.step(e.off, 3, head + t(` The first colour of the first palette is #${c.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()} (${c.join(', ')}).`, ` İlk paletin ilk rengi #${c.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()} (${c.join(', ')}).`));
        }
      } else if (e) {
        let ns = '';
        for (let j = i - 1; j >= 0 && !ns; j--) if (/_(START|END)$/.test(ents[j]!.name)) ns = ents[j]!.name.endsWith('_START') ? ents[j]!.name : '-';
        const sprite = /^S+_START$/.test(ns);
        B.step(e.off, e.size, t(`Follow the first lump with data, ${label(e.name)}, to ${hx(e.off)}: ${size(t, e.size)}.`, `Veri içeren ilk lump’ı, ${label(e.name)}, ${hx(e.off)} konumuna izle: ${size(t, e.size)}.`)
          + (sprite ? t(` It comes after ${ns}: lumps between S_START and S_END are sprites, stored as pictures. This page does not decode pictures.`, ` ${ns} işaretçisinden sonra geliyor: S_START ile S_END arasındaki lump’lar resim olarak saklanan sprite’lardır. Bu sayfa resimleri çözmez.`)
            : t(' This page does not decode this lump type.', ' Bu sayfa bu lump türünü çözmez.')));
      }
    }

    // every lump against the file: past the end, overlaps, and bytes nothing points to
    const live = ents.filter((e) => e.size && e.off < len).map((e) => ({ e, o: e.off, z: Math.min(e.off + e.size, len) }));
    if (!live.length) return;
    const past = ents.filter((e) => e.size && e.off + e.size > len).length;
    const spansAll = [{ o: 0, z: HDR }, { o: dir, z: Math.min(dirEnd, len) }, ...live].sort((a, c) => a.o - c.o || a.z - c.z);
    let top = 0;
    let ov = 0;
    let gap = 0;
    for (const s of spansAll) {
      if (s.o < top) ov++;
      else gap += s.o - top;
      top = Math.max(top, s.z);
    }
    const lastL = live.reduce((a, c) => (c.z > a.z ? c : a));
    B.step(lastL.o, lastL.z - lastL.o, t(`Check every lump against the file: the one that ends last is ${label(lastL.e.name)}, at ${hx(lastL.z)}, in a file of ${size(t, len)}.`, `Her lump’ı dosyayla karşılaştır: en son biten ${label(lastL.e.name)}, ${hx(lastL.z)} konumunda; dosya ${size(t, len)}.`)
      + (fit > ents.length ? t(` Only the first ${num(ents.length)} entries are checked.`, ` Yalnızca ilk ${num(ents.length)} girdi denetlenir.`) : '')
      + (past ? t(` ${num(past)} ${past === 1 ? 'lump runs' : 'lumps run'} past the end of the file.`, ` ${num(past)} lump dosyanın sonunu aşıyor.`) : t(' No lump runs past the end of the file.', ' Hiçbir lump dosyanın sonunu aşmıyor.'))
      + (ov ? t(` Lumps, the header and the directory overlap in ${num(ov)} ${ov === 1 ? 'place' : 'places'}.`, ` Lump’lar, başlık ve dizin ${num(ov)} yerde çakışıyor.`) : t(' None overlaps the header, the directory or another lump.', ' Hiçbiri başlıkla, dizinle ya da başka bir lump’la çakışmıyor.'))
      + (gap ? t(` ${size(t, gap)} between them belong to nothing.`, ` Aralarındaki ${size(t, gap)} hiçbir şeye ait değil.`) : ''));
    if (top < len) B.step(top, len - top, t(`The last ${size(t, len - top)}, from ${hx(top)}, belong to no lump and lie outside the directory: nothing in the WAD points to them.`, `${hx(top)} konumundan başlayan son ${size(t, len - top)} hiçbir lump’a ait değil ve dizinin dışında: WAD içinde hiçbir şey onlara işaret etmiyor.`));
  }

  // the directory first: it must be mapped whole before the lump records use up the field cap
  if (fit) {
    B.group(t('Directory', 'Dizin'));
    for (const e of ents) {
      add(e.p, 4, 'len', t('Lump offset', 'Lump ofseti'), hx(e.off), t('Where the lump starts, from the start of the file. Markers often hold the current write position.', 'Lump’ın dosya başından itibaren başladığı yer. İşaretçilerde çoğu zaman o anki yazma konumu durur.'));
      if (e.size && e.off >= b.length) B.bad(true);
      else if (e.size && e.off < HDR) B.bad();
      add(e.p + 4, 4, 'len', t('Lump size', 'Lump boyutu'), by(e.size), t('Length of the lump in bytes; 0 for a marker.', 'Lump’ın byte cinsinden uzunluğu; işaretçide 0.'));
      if (e.off < b.length && e.off + e.size > b.length) B.bad(true);
      add(e.p + 8, 8, 'str', t('Lump name', 'Lump adı'), e.size ? e.name : t(`${e.name} (marker)`, `${e.name} (işaretçi)`), t('Up to 8 ASCII characters, NUL-padded. A size-0 lump is a marker: a map header such as MAP01 or E1M1, or a namespace bound such as S_START and S_END.', 'NUL ile doldurulmuş en fazla 8 ASCII karakter. Boyutu 0 olan lump bir işaretçidir: MAP01 ya da E1M1 gibi harita başlığı ya da S_START ve S_END gibi ad alanı sınırı.'));
    }
    if (fit > MAX_ROWS) add(dir + MAX_ROWS * ENTRY, (fit - MAX_ROWS) * ENTRY, 'len', t('More directory entries', 'Diğer dizin girdileri'), t(`${fit - MAX_ROWS} entries`, `${fit - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
  }
  for (const e of lumps) {
    const z = Math.min(e.off + e.size, b.length);
    if (z < e.off + e.size) B.short(b.length);
    B.group(e.name || t('Unnamed lump', 'Adsız lump'));
    const o = e.off;
    if (e.name === 'THINGS' && !hexen) {
      recs('THINGS', o, z, 10, [
        [4, 'dat', t('Thing position', 'Nesne konumu'), xy, t('X and Y in map units, signed 16-bit each.', 'Harita birimiyle X ve Y, her biri işaretli 16 bit.')],
        [2, 'hdr', t('Thing angle', 'Nesne açısı'), (p) => `${s16(b, p)}°`, t('Facing direction in degrees: 0 is east, 90 north.', 'Derece cinsinden bakış yönü: 0 doğu, 90 kuzey.')],
        [2, 'hdr', t('Thing type', 'Nesne türü'), (p) => {
          const x = r.u16(p);
          return x >= 1 && x <= 4 ? t(`${x} (player ${x} start)`, `${x} (oyuncu ${x} başlangıcı)`) : x === 11 ? t('11 (deathmatch start)', '11 (deathmatch başlangıcı)') : String(x);
        }, t('The editor number (DoomEdNum) the engine looks up: a player start, monster, item or decoration.', 'Motorun aradığı editör numarası (DoomEdNum): oyuncu başlangıcı, canavar, eşya ya da süs.')],
        [2, 'hdr', t('Thing flags', 'Nesne bayrakları'), (p) => flagVal(r.u16(p), thingBits, t), t('Which skill levels and game modes place the thing.', 'Nesnenin hangi zorluk seviyelerinde ve oyun kiplerinde yerleştirildiği.'), thingBits],
      ]);
    } else if (e.name === 'LINEDEFS' && !hexen) {
      const vc = vertices(e.i);
      const LINE = t('Linedef vertices', 'Çizgi köşeleri');
      recs('LINEDEFS', o, z, 14, [
        [4, 'dat', LINE, (p) => t(`${r.u16(p)} to ${r.u16(p + 2)}`, `başlangıç ${r.u16(p)}, bitiş ${r.u16(p + 2)}`), t('Start and end vertex numbers in VERTEXES; the right side faces right when walking from start to end.', 'VERTEXES içindeki başlangıç ve bitiş köşe numaraları; baştan sona yürürken sağ yüz sağa bakar.')],
        [2, 'hdr', t('Linedef flags', 'Çizgi bayrakları'), (p) => flagVal(r.u16(p), lineBits, t), '', lineBits],
        [2, 'hdr', t('Special', 'Özel eylem'), (p) => String(r.u16(p)), t('Action type such as a door or lift; 0 for none.', 'Kapı ya da asansör gibi eylem türü; yoksa 0.')],
        [2, 'hdr', t('Sector tag', 'Sektör etiketi'), (p) => String(r.u16(p)), t('The special acts on sectors with this tag.', 'Özel eylem bu etiketi taşıyan sektörlere uygulanır.')],
        [4, 'dat', t('Sidedefs', 'Yan tanımları'), (p) => t(`right ${sidedef(r.u16(p))}, left ${sidedef(r.u16(p + 2))}`, `sağ ${sidedef(r.u16(p))}, sol ${sidedef(r.u16(p + 2))}`), t('Sidedef numbers of the right and left side; 0xFFFF (−1) means no side.', 'Sağ ve sol yüzün yan tanımı numaraları; 0xFFFF (−1) yüz olmadığını belirtir.')],
      ], (p, name) => name === LINE && Math.max(r.u16(p), r.u16(p + 2)) >= vc);
    } else if (e.name === 'SIDEDEFS') {
      recs('SIDEDEFS', o, z, 30, [
        [4, 'dat', t('Texture offset', 'Doku ofseti'), (p) => `x ${s16(b, p)}, y ${s16(b, p + 2)}`],
        [8, 'str', t('Upper texture', 'Üst doku'), tex, t('Texture name, NUL-padded to 8 bytes; "-" means none.', '8 byte’a NUL ile doldurulmuş doku adı; "-" doku olmadığını belirtir.')],
        [8, 'str', t('Lower texture', 'Alt doku'), tex],
        [8, 'str', t('Middle texture', 'Orta doku'), tex],
        [2, 'hdr', t('Sector', 'Sektör'), (p) => String(r.u16(p)), t('Number of the sector this side faces.', 'Bu yüzün baktığı sektörün numarası.')],
      ]);
    } else if (e.name === 'VERTEXES') {
      recs('VERTEXES', o, z, 4, [[4, 'dat', t('Vertex', 'Köşe'), xy, t('X and Y in map units, signed 16-bit each.', 'Harita birimiyle X ve Y, her biri işaretli 16 bit.')]]);
    } else if (e.name === 'SECTORS') {
      const unit = (p: number) => t(`${s16(b, p)} units`, `${s16(b, p)} birim`);
      recs('SECTORS', o, z, 26, [
        [2, 'hdr', t('Floor height', 'Zemin yüksekliği'), unit],
        [2, 'hdr', t('Ceiling height', 'Tavan yüksekliği'), unit],
        [8, 'str', t('Floor flat', 'Zemin dokusu'), tex, t('Name of the flat (floor or ceiling texture), NUL-padded to 8 bytes.', 'Zemin ya da tavan dokusunun (flat) adı, 8 byte’a NUL ile doldurulmuş.')],
        [8, 'str', t('Ceiling flat', 'Tavan dokusu'), tex],
        [2, 'hdr', t('Light level', 'Işık seviyesi'), (p) => String(s16(b, p)), t('Brightness from 0 (dark) to 255.', '0 (karanlık) ile 255 arasında parlaklık.')],
        [2, 'hdr', t('Sector special', 'Sektör özelliği'), (p) => String(r.u16(p)), t('Effect such as damage or flickering light; 0 for none.', 'Hasar ya da titreyen ışık gibi etki; yoksa 0.')],
        [2, 'hdr', t('Sector tag', 'Sektör etiketi'), (p) => String(r.u16(p)), t('Linedef specials with the same tag act on this sector.', 'Aynı etiketli çizgi eylemleri bu sektöre uygulanır.')],
      ]);
    } else if (e.name === 'PLAYPAL' && z - o >= 3) {
      const [cr, cg, cb] = [b[o]!, b[o + 1]!, b[o + 2]!];
      const p = add(o, 3, 'dat', t('First colour', 'İlk renk'), `#${[cr, cg, cb].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()} (${cr}, ${cg}, ${cb})`, t('Colour 0 of the first palette as red, green, blue bytes.', 'İlk paletin 0 numaralı rengi; kırmızı, yeşil, mavi byte’ları.'));
      const k = Math.floor(e.size / 768);
      if (p < z) add(p, z - p, 'dat', t('Palette data', 'Palet verisi'), t(`${k} × 256 colours`, `${k} × 256 renk`), t('Palettes of 256 RGB colours (768 bytes each); the engine switches between them for damage and pickup tints.', '256 RGB renkten oluşan paletler (her biri 768 byte); motor hasar ve eşya alma renk tonları için aralarında geçiş yapar.'));
    } else {
      add(o, z - o, 'dat', t('Lump data', 'Lump verisi'), by(e.size), t('The lump’s bytes; this page does not decode this lump type.', 'Lump’ın byte’ları; bu sayfa bu lump türünü çözmez.'));
    }
  }

  if (dir >= HDR && dirEnd < b.length && fit < n) {
    B.group(t('Directory', 'Dizin'));
    add(dirEnd, b.length - dirEnd, 'len', t('Cut directory entry', 'Kesik dizin girdisi'), by(b.length - dirEnd), t('The file ends inside a 16-byte directory entry.', 'Dosya 16 byte’lık bir dizin girdisinin içinde bitiyor.'));
  }

  // bytes no directory entry points to: holes between lumps, and data after the last part of the file
  spans.sort((a, c) => a[0] - c[0]);
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p) B.add(p, o - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(o - p), t('Bytes between lumps that no directory entry points to, such as padding or a lump whose entry was removed.', 'Hiçbir dizin girdisinin işaret etmediği, lump’lar arasındaki byte’lar: dolgu ya da girdisi silinmiş bir lump gibi.'));
    p = Math.max(p, z);
  }
  if (p < b.length && n && dir >= b.length) B.add(p, b.length - p, 'dat', t('Lump data', 'Lump verisi'), by(b.length - p), t('The lumps’ bytes. The directory that names them lies past the end of the file, so they cannot be told apart.', 'Lump’ların byte’ları. Onları adlandıran dizin dosyanın sonundan ötede; bu yüzden birbirinden ayrılamazlar.'));
  else if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last lump and the directory; nothing in the WAD points to them.', 'Son lump’tan ve dizinden sonraki byte’lar; WAD içinde hiçbir şey onlara işaret etmez.'));
    B.trailing();
  }
}
