import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Unit records mapped one by one; the rest of a longer UNIT section is one field. */
const MAX_UNITS = 2_000;

/** First section 'TYPE' with a short length that fits, holding 'WAR2 MAP'. */
export function pudMatch(b: Uint8Array) {
  if (b.length < 18 || !at(b, 0, 'TYPE') || !at(b, 8, 'WAR2 MAP')) return false;
  const n = reader(b, true).u32(4);
  return n >= 10 && n <= 64 && 8 + n <= b.length;
}

/** A section name: four characters, upper-case letters, digits or spaces. */
const isName = (b: Uint8Array, o: number) => {
  for (let i = o; i < o + 4; i++) if (!(b[i] === 0x20 || (b[i]! >= 0x41 && b[i]! <= 0x5a) || (b[i]! >= 0x30 && b[i]! <= 0x39))) return false;
  return true;
};

/** NUL-terminated text; bytes outside printable ASCII show as '?'. */
const text = (b: Uint8Array, o: number, z: number) => {
  let s = '';
  for (let i = o; i < z && b[i] !== 0; i++) s += b[i]! >= 0x20 && b[i]! < 0x7f ? String.fromCharCode(b[i]!) : '?';
  return s;
};

/** Slot i of the 16 per-player tables: players 1-8, unused 9-15, then the neutral player. */
const slot = (i: number, t: T) => (i < 8 ? t(`player ${i + 1}`, `oyuncu ${i + 1}`) : i < 15 ? t(`unused ${i + 1}`, `kullanılmayan ${i + 1}`) : t('neutral', 'tarafsız'));

export function pud(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);

  const desc: Record<string, [string, string]> = {
    TYPE: ['File type tag: identifies the file as a Warcraft II map.', 'Dosya türü etiketi: dosyayı Warcraft II haritası olarak tanıtır.'],
    VER: ['Map format version.', 'Harita biçimi sürümü.'],
    DESC: ['The map description shown when the map is picked.', 'Harita seçilirken gösterilen harita açıklaması.'],
    OWNR: ['Who controls each of the 16 player slots.', '16 oyuncu yuvasının her birini kimin yönettiği.'],
    ERA: ['Terrain tileset.', 'Arazi karo seti.'],
    ERAX: ['Terrain tileset for the expansion; it takes the place of ERA.', 'Genişleme paketi için arazi karo seti; ERA’nın yerini alır.'],
    DIM: ['Map width and height in tiles.', 'Karo cinsinden harita genişliği ve yüksekliği.'],
    UDTA: ['Unit data: a flag to use the default unit stats, then the stats of every unit type.', 'Birim verisi: varsayılan birim değerlerini kullanma bayrağı, ardından her birim türünün değerleri.'],
    ALOW: ['Allowed units, spells and upgrades for each player, as bit masks.', 'Her oyuncu için izin verilen birimler, büyüler ve yükseltmeler; bit maskeleri olarak.'],
    UGRD: ['Upgrade data: a default flag, then the time and cost of every upgrade.', 'Yükseltme verisi: varsayılan bayrağı, ardından her yükseltmenin süresi ve maliyeti.'],
    SIDE: ['Race of each of the 16 player slots.', '16 oyuncu yuvasının her birinin ırkı.'],
    SGLD: ['Starting gold of each player, 16 words.', 'Her oyuncunun başlangıç altını, 16 word.'],
    SLBR: ['Starting lumber of each player, 16 words.', 'Her oyuncunun başlangıç keresteleri, 16 word.'],
    SOIL: ['Starting oil of each player, 16 words.', 'Her oyuncunun başlangıç petrolü, 16 word.'],
    AIPL: ['AI script of each player, one byte each.', 'Her oyuncunun yapay zekâ betiği, her biri bir byte.'],
    MTXM: ['Tile map: one 16-bit tileset index per tile, row by row.', 'Karo haritası: her karo için satır satır bir 16 bitlik karo seti indeksi.'],
    SQM: ['Movement map: 16-bit flags per tile that say what can move or build there.', 'Hareket haritası: karo başına neyin hareket edebileceğini ya da inşa edilebileceğini söyleyen 16 bitlik bayraklar.'],
    OILM: ['Oil concentration map, one byte per tile; the game does not use it.', 'Petrol yoğunluğu haritası, karo başına bir byte; oyun bunu kullanmaz.'],
    REGM: ['Action map: 16-bit region and passability codes per tile.', 'Eylem haritası: karo başına 16 bitlik bölge ve geçilebilirlik kodları.'],
    UNIT: ['Units placed on the map, 8 bytes each.', 'Haritaya yerleştirilen birimler, her biri 8 byte.'],
  };
  const owner = (x: number) =>
    [t('passive computer', 'pasif bilgisayar'), t('computer', 'bilgisayar'), t('neutral, passive computer', 'tarafsız, pasif bilgisayar'), t('nobody', 'kimse'), t('computer', 'bilgisayar'), t('human', 'insan oyuncu'), t('rescue, passive', 'kurtarılacak, pasif'), t('rescue, active', 'kurtarılacak, aktif')][x] ?? t('passive computer', 'pasif bilgisayar');
  const race = (x: number) => [t('human', 'insan'), t('orc', 'ork'), t('neutral', 'tarafsız')][x] ?? t('unknown', 'bilinmiyor');
  const era = (x: number) => [t('forest', 'orman'), t('winter', 'kış'), t('wasteland', 'çorak arazi'), t('swamp', 'bataklık')][x] ?? t('unknown', 'bilinmiyor');
  const unitName: Record<number, [string, string]> = {
    0x00: ['footman', 'piyade'], 0x01: ['grunt', 'grunt'], 0x02: ['peasant', 'köylü'], 0x03: ['peon', 'peon'],
    0x5c: ['gold mine', 'altın madeni'], 0x5d: ['oil patch', 'petrol alanı'], 0x5e: ['human start location', 'insan başlangıç noktası'], 0x5f: ['orc start location', 'ork başlangıç noktası'],
  };

  let p = 0;
  let first = true;
  while (p < b.length) {
    if (!isName(b, p) || (first && !at(b, 0, 'TYPE'))) break;
    const name = r.str(p, Math.min(4, b.length - p)).trimEnd();
    B.group(name);
    const left = b.length - p;
    if (left < 8) {
      B.add(p, left, 'str', t('Cut section header', 'Kesik bölüm başlığı'), by(left), t('The file ends inside the 8-byte section header (name and length).', 'Dosya 8 byte’lık bölüm başlığının (ad ve uzunluk) içinde bitiyor.'));
      B.bad(true);
      B.short(b.length);
      return;
    }
    B.add(p, 4, first ? 'sig' : 'str', t('Section name', 'Bölüm adı'), name, desc[name] ? t(...desc[name]) : t('A section this page does not know; its length lets readers skip it.', 'Bu sayfanın tanımadığı bir bölüm; uzunluğu okuyucuların onu atlamasını sağlar.'));
    const len = r.u32(p + 4);
    B.add(p + 4, 4, 'len', t('Section length', 'Bölüm uzunluğu'), by(len), t('Length of the section data after this 8-byte header, 32-bit little-endian.', 'Bu 8 byte’lık başlıktan sonraki bölüm verisinin uzunluğu, 32 bit little-endian.'));
    const o = p + 8;
    const z = Math.min(o + len, b.length);
    if (o + len > b.length) B.bad(true), B.short(b.length);
    first = false;
    let q = o;
    const rest = () => {
      if (q < z) B.add(q, z - q, 'dat', t('Section data', 'Bölüm verisi'), by(z - q), desc[name] ? t(...desc[name]) : t('The section’s bytes; this page does not decode this section.', 'Bölümün byte’ları; bu sayfa bu bölümü çözmez.'));
    };
    const word = (n: string, v: (x: number) => string, d = '') => {
      if (q + 2 <= z) q = B.add(q, 2, 'hdr', n, v(r.u16(q)), d);
    };
    const perPlayer = (n: string, v: (x: number) => string, d: string) => {
      for (let i = 0; i < 16 && q < z; i++) q = B.add(q, 1, 'hdr', n, `${slot(i, t)}: ${v(b[q]!)}`, d);
    };

    if (name === 'TYPE') {
      if (z - q >= 10) q = B.add(q, 10, 'sig', t('File type', 'Dosya türü'), text(b, q, q + 10), t('"WAR2 MAP" padded with NULs to 10 bytes.', 'NUL ile 10 byte’a doldurulmuş "WAR2 MAP".'));
      word(t('Unknown', 'Bilinmiyor'), hx, t('Two bytes not documented; maps carry 0x0A 0xFF here.', 'Belgelenmemiş iki byte; haritalarda burada 0x0A 0xFF bulunur.'));
      if (q + 4 <= z) q = B.add(q, 4, 'hdr', t('ID tag', 'Kimlik etiketi'), hx(r.u32(q)), t('A number checked in multiplayer games so that every player has the same map.', 'Çok oyunculu oyunlarda her oyuncunun aynı haritaya sahip olduğunu denetlemek için kullanılan sayı.'));
    } else if (name === 'VER') {
      word(t('Version', 'Sürüm'), (x) => (x === 17 ? t('17 (Warcraft II)', '17 (Warcraft II)') : x === 19 ? t('19 (Beyond the Dark Portal)', '19 (Beyond the Dark Portal)') : String(x)), t('17 (0x11) for maps of the original game, 19 (0x13) for maps of the Beyond the Dark Portal expansion.', 'Asıl oyunun haritaları için 17 (0x11), Beyond the Dark Portal genişleme paketinin haritaları için 19 (0x13).'));
    } else if (name === 'DESC' && z > q) {
      q = B.add(q, z - q, 'str', t('Description', 'Açıklama'), text(b, q, z), t(...desc.DESC!));
    } else if (name === 'OWNR') {
      perPlayer(t('Player controller', 'Oyuncu denetleyicisi'), owner, t('2 neutral or passive computer, 3 nobody, 4 computer, 5 human, 6 and 7 rescue (passive, active); 0, 1 and 8 and up also work as passive computer, computer and passive computer.', '2 tarafsız ya da pasif bilgisayar, 3 kimse, 4 bilgisayar, 5 insan oyuncu, 6 ve 7 kurtarılacak (pasif, aktif); 0, 1 ve 8 ile üstü de pasif bilgisayar, bilgisayar ve pasif bilgisayar olarak çalışır.'));
    } else if (name === 'SIDE') {
      perPlayer(t('Player race', 'Oyuncu ırkı'), race, t('0 human, 1 orc, 2 neutral.', '0 insan, 1 ork, 2 tarafsız.'));
    } else if (name === 'ERA' || name === 'ERAX') {
      word(t('Terrain', 'Arazi'), (x) => `${x} (${era(x)})`, t('0 forest, 1 winter, 2 wasteland, 3 swamp.', '0 orman, 1 kış, 2 çorak arazi, 3 bataklık.'));
    } else if (name === 'DIM') {
      word(t('Map width', 'Harita genişliği'), (x) => t(`${x} tiles`, `${x} karo`), t('Width in 32-pixel tiles: 32, 64, 96 or 128.', '32 piksellik karo cinsinden genişlik: 32, 64, 96 ya da 128.'));
      word(t('Map height', 'Harita yüksekliği'), (x) => t(`${x} tiles`, `${x} karo`));
    } else if (name === 'MTXM' && z > q) {
      q = B.add(q, z - q, 'dat', t('Tile map', 'Karo haritası'), t(`${(z - q) >> 1} tiles`, `${(z - q) >> 1} karo`), t(...desc.MTXM!));
    } else if (name === 'UNIT') {
      const count = Math.floor((z - q) / 8);
      for (let i = 0; i < Math.min(count, MAX_UNITS); i++) {
        q = B.add(q, 4, 'dat', t('Unit position', 'Birim konumu'), `(${r.u16(q)}, ${r.u16(q + 2)})`, t('X and Y in tiles, 16-bit each.', 'Karo cinsinden X ve Y, her biri 16 bit.'));
        const ty = b[q]!;
        const un = unitName[ty];
        q = B.add(q, 1, 'hdr', t('Unit type', 'Birim türü'), un ? `${hx(ty)} (${t(...un)})` : hx(ty), t('Unit type number, such as 0x5C gold mine, 0x5D oil patch, 0x5E and 0x5F human and orc start locations.', 'Birim türü numarası; örneğin 0x5C altın madeni, 0x5D petrol alanı, 0x5E ve 0x5F insan ve ork başlangıç noktaları.'));
        q = B.add(q, 1, 'hdr', t('Unit owner', 'Birim sahibi'), slot(b[q]! & 15, t) + (b[q]! > 15 ? ` (${hx(b[q]!)})` : ''), t('Player slot 0-15; 15 is the neutral player.', '0-15 oyuncu yuvası; 15 tarafsız oyuncudur.'));
        const v = r.u16(q);
        const res = ty === 0x5c ? t(`${v} (${v * 2500} gold)`, `${v} (${v * 2500} altın)`) : ty === 0x5d ? t(`${v} (${v * 2500} oil)`, `${v} (${v * 2500} petrol)`) : v === 0 ? t('0 (passive)', '0 (pasif)') : v === 1 ? t('1 (active)', '1 (aktif)') : String(v);
        q = B.add(q, 2, 'hdr', t('Unit value', 'Birim değeri'), res, t('For a gold mine or oil patch the resources divided by 2500; for other units 0 passive, 1 active.', 'Altın madeni ya da petrol alanında 2500’e bölünmüş kaynak miktarı; diğer birimlerde 0 pasif, 1 aktif.'));
      }
      if (count > MAX_UNITS) q = B.add(q, (count - MAX_UNITS) * 8, 'dat', t('More units', 'Diğer birimler'), t(`${count - MAX_UNITS} units`, `${count - MAX_UNITS} birim`), t(`Only the first ${MAX_UNITS} units are mapped one by one.`, `Yalnızca ilk ${MAX_UNITS} birim tek tek gösterilir.`));
      if (q < z) q = B.add(q, z - q, 'dat', t('Partial unit', 'Eksik birim'), by(z - q), t('Bytes left over: the section length is not a multiple of the 8-byte unit record.', 'Artan byte’lar: bölüm uzunluğu 8 byte’lık birim kaydının katı değil.'));
    }
    rest();
    p = z;
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes that do not start with a section name; readers stop here.', 'Bir bölüm adıyla başlamayan byte’lar; okuyucular burada durur.'));
    B.trailing();
  }
}
