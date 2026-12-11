import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Bit, Builder, Kind } from '../core/model';

/** Directory entries and lump records mapped one by one; the rest of a longer table or lump is one field. */
const MAX_ROWS = 20_000;
const MAX_RECORDS = 2_000;
const HDR = 12;
const ENTRY = 16;

/** 'IWAD' or 'PWAD', then a directory that starts after the header and fits in the file. */
export function wadMatch(b: Uint8Array) {
  if (b.length < HDR || !(at(b, 0, 'IWAD') || at(b, 0, 'PWAD'))) return false;
  const r = reader(b, true);
  const n = r.u32(4);
  const d = r.u32(8);
  return d >= HDR && d + n * ENTRY <= b.length;
}

/** A NUL-padded 8-byte name; bytes outside printable ASCII show as '?'. */
const name8 = (b: Uint8Array, o: number) => {
  let s = '';
  for (let i = o; i < o + 8 && i < b.length && b[i] !== 0; i++) s += b[i]! >= 0x20 && b[i]! < 0x7f ? String.fromCharCode(b[i]!) : '?';
  return s;
};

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

  B.group(t('Header', 'Başlık'));
  if (b.length < 4) return B.short(b.length), void add(0, b.length, 'sig', t('Identification', 'Tanımlama'), r.str(0, b.length));
  const id = r.str(0, 4);
  add(0, 4, 'sig', t('Identification', 'Tanımlama'), id === 'IWAD' ? t('IWAD (internal WAD)', 'IWAD (dahili WAD)') : id === 'PWAD' ? t('PWAD (patch WAD)', 'PWAD (yama WAD)') : id, t('IWAD marks a complete game data file that the engine loads first; PWAD a patch WAD whose lumps replace or add to it, such as user-made maps.', 'IWAD, motorun önce yüklediği eksiksiz oyun verisi dosyasını işaretler; PWAD ise lump’ları onun yerine geçen ya da ona eklenen yama WAD’ıdır, örneğin kullanıcı yapımı haritalar.'));
  if (b.length < 8) return B.short(b.length), void add(4, b.length - 4, 'len', t('Lump count', 'Lump sayısı'), '');
  const n = r.u32(4);
  add(4, 4, 'len', t('Lump count', 'Lump sayısı'), t(`${n} lumps`, `${n} lump`), t('Number of 16-byte entries in the directory. Each entry names one lump, a block of data such as a map part, a graphic or a sound.', 'Dizindeki 16 byte’lık girdi sayısı. Her girdi bir lump’ı, yani harita parçası, grafik ya da ses gibi bir veri bloğunu adlandırır.'));
  if (b.length < HDR) return B.short(b.length), void add(8, b.length - 8, 'len', t('Directory offset', 'Dizin ofseti'), '');
  const dir = r.u32(8);
  add(8, 4, 'len', t('Directory offset', 'Dizin ofseti'), hx(dir), t('Where the directory starts, from the start of the file. It is usually after the lumps, but may come anywhere.', 'Dizinin dosya başından itibaren başladığı yer. Genellikle lump’lardan sonradır ama herhangi bir yerde olabilir.'));
  if (dir < HDR || dir > b.length) B.bad(dir > b.length);

  // the directory: entries that fit in the file, each (offset, size, name)
  const fit = dir >= HDR && dir < b.length ? Math.min(n, Math.floor((b.length - dir) / ENTRY)) : 0;
  if (dir >= HDR && fit < n) B.short(b.length);
  const ents = Array.from({ length: Math.min(fit, MAX_ROWS) }, (_, i) => {
    const p = dir + i * ENTRY;
    return { p, off: r.u32(p), size: r.u32(p + 4), name: name8(b, p + 8) };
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

  const recs = (lump: string, o: number, z: number, size: number, cols: Col[]) => {
    const count = Math.floor((z - o) / size);
    for (let i = 0; i < Math.min(count, MAX_RECORDS); i++) {
      let p = o + i * size;
      for (const [w, k, name, val, desc, bits] of cols) {
        p = add(p, w, k, name, val(p), desc ?? '');
        if (bits) B.bits(bits);
      }
    }
    let p = o + Math.min(count, MAX_RECORDS) * size;
    if (count > MAX_RECORDS) p = add(p, (count - MAX_RECORDS) * size, 'dat', t('More records', 'Diğer kayıtlar'), t(`${count - MAX_RECORDS} records`, `${count - MAX_RECORDS} kayıt`), t(`Only the first ${MAX_RECORDS} records of ${lump} are mapped one by one.`, `${lump} lump’ının yalnızca ilk ${MAX_RECORDS} kaydı tek tek gösterilir.`));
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
  const sidedef = (x: number) => (x === 0xffff ? t('none', 'yok') : String(x));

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
      recs('LINEDEFS', o, z, 14, [
        [4, 'dat', t('Linedef vertices', 'Çizgi köşeleri'), (p) => t(`${r.u16(p)} to ${r.u16(p + 2)}`, `başlangıç ${r.u16(p)}, bitiş ${r.u16(p + 2)}`), t('Start and end vertex numbers in VERTEXES; the right side faces right when walking from start to end.', 'VERTEXES içindeki başlangıç ve bitiş köşe numaraları; baştan sona yürürken sağ yüz sağa bakar.')],
        [2, 'hdr', t('Linedef flags', 'Çizgi bayrakları'), (p) => flagVal(r.u16(p), lineBits, t), '', lineBits],
        [2, 'hdr', t('Special', 'Özel eylem'), (p) => String(r.u16(p)), t('Action type such as a door or lift; 0 for none.', 'Kapı ya da asansör gibi eylem türü; yoksa 0.')],
        [2, 'hdr', t('Sector tag', 'Sektör etiketi'), (p) => String(r.u16(p)), t('The special acts on sectors with this tag.', 'Özel eylem bu etiketi taşıyan sektörlere uygulanır.')],
        [4, 'dat', t('Sidedefs', 'Yan tanımları'), (p) => t(`right ${sidedef(r.u16(p))}, left ${sidedef(r.u16(p + 2))}`, `sağ ${sidedef(r.u16(p))}, sol ${sidedef(r.u16(p + 2))}`), t('Sidedef numbers of the right and left side; 0xFFFF (−1) means no side.', 'Sağ ve sol yüzün yan tanımı numaraları; 0xFFFF (−1) yüz olmadığını belirtir.')],
      ]);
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

  if (fit) {
    B.group(t('Directory', 'Dizin'));
    for (const e of ents) {
      add(e.p, 4, 'len', t('Lump offset', 'Lump ofseti'), hx(e.off), t('Where the lump starts, from the start of the file. Markers often hold the current write position.', 'Lump’ın dosya başından itibaren başladığı yer. İşaretçilerde çoğu zaman o anki yazma konumu durur.'));
      if (e.size && e.off >= b.length) B.bad(true);
      add(e.p + 4, 4, 'len', t('Lump size', 'Lump boyutu'), by(e.size), t('Length of the lump in bytes; 0 for a marker.', 'Lump’ın byte cinsinden uzunluğu; işaretçide 0.'));
      if (e.off < b.length && e.off + e.size > b.length) B.bad(true);
      add(e.p + 8, 8, 'str', t('Lump name', 'Lump adı'), e.size ? e.name : t(`${e.name} (marker)`, `${e.name} (işaretçi)`), t('Up to 8 ASCII characters, NUL-padded. A size-0 lump is a marker: a map header such as MAP01 or E1M1, or a namespace bound such as S_START and S_END.', 'NUL ile doldurulmuş en fazla 8 ASCII karakter. Boyutu 0 olan lump bir işaretçidir: MAP01 ya da E1M1 gibi harita başlığı ya da S_START ve S_END gibi ad alanı sınırı.'));
    }
    if (fit > MAX_ROWS) add(dir + MAX_ROWS * ENTRY, (fit - MAX_ROWS) * ENTRY, 'len', t('More directory entries', 'Diğer dizin girdileri'), t(`${fit - MAX_ROWS} entries`, `${fit - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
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
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last lump and the directory; nothing in the WAD points to them.', 'Son lump’tan ve dizinden sonraki byte’lar; WAD içinde hiçbir şey onlara işaret etmez.'));
    B.trailing();
  }
}
