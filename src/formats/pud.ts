import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { MAX_STEPS, size } from '../core/model';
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

/** Unit types whose value counts resources in 2500s: human and orc oil well, gold mine, oil patch. */
const holds = (ty: number) => ty === 0x56 || ty === 0x57 || ty === 0x5c || ty === 0x5d;

/** Sections the read-order tour steps through one by one before it sums up the rest. */
const TOUR_SECTIONS = 30;
/** Bytes per tile in the per-tile map sections. */
const PER_TILE: Record<string, number> = { MTXM: 2, SQM: 2, REGM: 2, OILM: 1 };

/** Records how a map loader walks the section chain: TYPE first, then each section by its length. Returns the map size of the first DIM section. */
function tour(b: Uint8Array, B: Builder, desc: Record<string, [string, string]>, owner: (x: number) => string, race: (x: number) => string, era: (x: number) => string, unitName: Record<number, [string, string]>): [number, number] | undefined {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  let used = 0;
  const step = (o: number, n: number, say: string) => (used++, B.step(o, n, say));

  // the same walk as the parser: stop at a name that is not a section name, a cut header or a length past the end
  const secs: { name: string; p: number; n: number }[] = [];
  let p = 0;
  let stop: 'end' | 'cut' | 'head' | 'junk' = 'end';
  while (p < len) {
    // a file cut inside a name is judged on the characters it still has
    const part = String.fromCharCode(...b.subarray(p, p + 4));
    if (p === 0 ? !'TYPE'.startsWith(part) : !/^[A-Z0-9 ]*$/.test(part)) { stop = 'junk'; break; }
    if (len - p < 8) { stop = 'head'; break; }
    const n = r.u32(p + 4);
    secs.push({ name: r.str(p, 4).trimEnd(), p, n });
    if (p + 8 + n > len) { stop = 'cut'; break; }
    p += 8 + n;
  }
  if (!secs.length) {
    step(0, Math.min(8, len), stop === 'head'
      ? t(`The file is only ${size(t, len)} long; it ends inside the first 8-byte section header, which must be TYPE.`, `Dosya yalnızca ${size(t, len)} uzunluğunda; TYPE olması gereken ilk 8 byte’lık bölüm başlığının içinde bitiyor.`)
      : t('The file does not start with a TYPE section; the format requires TYPE first, so this is not a Warcraft II map.', 'Dosya bir TYPE bölümüyle başlamıyor; biçim ilk bölümün TYPE olmasını ister, bu yüzden bu bir Warcraft II haritası değil.'));
    return;
  }

  const dimSec = secs.find((s) => s.name === 'DIM' && s.n >= 4 && s.p + 12 <= len);
  const w = dimSec ? r.u16(dimSec.p + 8) : 0;
  const h = dimSec ? r.u16(dimSec.p + 10) : 0;
  const ends = (s: { p: number; n: number }) => {
    const z = s.p + 8 + s.n;
    const sum = `${hx(s.p + 8)} + ${num(s.n)} = ${hx(z)}`;
    if (z > len) return t(` It ends at ${sum}, past the end of the file at ${hx(len)}: the file is cut short or the length is wrong.`, ` Bitişi: ${sum}; dosya ise ${hx(len)} konumunda bitiyor: ya dosya yarıda kesilmiş ya da uzunluk yanlış.`);
    return z === len ? t(` It ends at ${sum}, the end of the file.`, ` Bitişi: ${sum}, dosyanın sonu.`) : t(` The next section starts at ${sum}.`, ` Sonraki bölüm ${sum} konumunda başlar.`);
  };
  const missing = (k: number) => t(`Its ${size(t, k)} of data are not all here.`, `${size(t, k)} verisinin tamamı burada yok.`);
  /** Players 1-8 of a per-player byte table, runs of equal meaning joined: “player 1: human; players 3-8: nobody”. */
  const players = (d: number, k: number, name: (x: number) => string) => {
    const out: string[] = [];
    for (let i = 0, j = 0; i < k; i = j) {
      while (j < k && name(b[d + j]!) === name(b[d + i]!)) j++;
      out.push((j - i > 1 ? t(`players ${i + 1}-${j}`, `oyuncu ${i + 1}-${j}`) : t(`player ${i + 1}`, `oyuncu ${i + 1}`)) + ': ' + name(b[d + i]!));
    }
    const s = out.join('; ') + '.';
    return s[0]!.toUpperCase() + s.slice(1);
  };
  const unit = (i: number, o: number) => {
    const x = r.u16(o), y = r.u16(o + 2), ty = b[o + 4]!, ow = b[o + 5]!, v = r.u16(o + 6);
    const un = unitName[ty];
    const own = slot(ow & 15, t) + (ow > 15 ? ` (${hx(ow)})` : '');
    const out = dimSec && (x >= w || y >= h) ? t(`, outside the ${w} × ${h} map`, `, ${w} × ${h} haritanın dışında`) : '';
    const val = holds(ty)
      ? t(`${v} × 2,500 = ${num(v * 2500)} ${ty === 0x5c ? 'gold' : 'oil'}`, `${v} × 2.500 = ${num(v * 2500)} ${ty === 0x5c ? 'altın' : 'petrol'}`)
      : v === 0 ? t('value 0, passive', 'değer 0, pasif') : v === 1 ? t('value 1, active', 'değer 1, aktif') : t(`value ${v}`, `değer ${v}`);
    return t(`Unit ${i} at (${x}, ${y})${out}: type ${hx(ty)}${un ? ` (${un[0]})` : ''}, owner ${own}, ${val}.`, `Birim ${i}, konum (${x}, ${y})${out}: tür ${hx(ty)}${un ? ` (${un[1]})` : ''}, sahibi ${own}, ${val}.`);
  };

  for (const [i, s] of secs.entries()) {
    // keep room for the summary and the closing step so the tour ends with its real last move
    if (i < secs.length - 1 && (i >= TOUR_SECTIONS || used >= MAX_STEPS - 6)) {
      const last = secs.at(-1)!;
      step(last.p, 8, t(`${secs.length - i} more sections follow, read the same way; the last one is ${last.name} at ${hx(last.p)}.`, `Aynı yolla okunan ${secs.length - i} bölüm daha var; sonuncusu ${hx(last.p)} konumundaki ${last.name}.`) + ends(last));
      break;
    }
    const d = s.p + 8;
    const k = Math.max(0, Math.min(s.n, len - d));
    const head = t(`${s.name} at ${hx(s.p)}, ${size(t, s.n)}. `, `${hx(s.p)} konumunda ${s.name}, ${size(t, s.n)}. `);
    let say = '';
    if (i === 0) {
      const first = t(`Read the first section header: the name TYPE and the 32-bit little-endian length ${num(s.n)}. Every section is a 4-character name, such a length and that many bytes of data; TYPE must come first.`, `İlk bölüm başlığını oku: ad TYPE, 32 bit little-endian uzunluk ${num(s.n)}. Her bölüm 4 karakterlik bir ad, böyle bir uzunluk ve o kadar byte veriden oluşur; ilk bölüm TYPE olmalıdır.`);
      const txt = text(b, 8, 8 + Math.min(k, 10));
      say = k < 10 ? t('The data should start with the 10-byte text “WAR2 MAP”, but ', 'Veri 10 byte’lık “WAR2 MAP” metniyle başlamalı, ama ')
          + (s.n < 10 ? t(`the section holds only ${size(t, s.n)}.`, `bölümde yalnızca ${size(t, s.n)} var.`) : t('the file ends first.', 'dosya daha önce bitiyor.'))
        : txt === 'WAR2 MAP' ? t('The data starts with “WAR2 MAP”: a Warcraft II map.', 'Veri “WAR2 MAP” ile başlıyor: bir Warcraft II haritası.')
        : t(`The data should start with “WAR2 MAP”, but it holds “${txt}”.`, `Veri “WAR2 MAP” ile başlamalı, ama “${txt}” içeriyor.`);
      if (k >= 16) say += t(` The ID tag at 0x14, ${hx(r.u32(20))}, is compared in multiplayer games so that every player has the same map.`, ` 0x14 konumundaki kimlik etiketi ${hx(r.u32(20))}; çok oyunculu oyunlarda her oyuncunun aynı haritaya sahip olduğunu denetlemek için karşılaştırılır.`);
      // with no data bytes here a data step would name bytes that are not TYPE's, so the header step says it all
      if (k) step(0, 8, first), step(8, s.n, say + ends(s));
      else step(0, 8, first + ' ' + say + ends(s));
      continue;
    }
    if (s.name === 'VER') {
      const v = k < 2 ? 0 : r.u16(d);
      say = k < 2 ? missing(2) : t(`Version ${v}`, `Sürüm ${v}`) + (v === 17 ? t(', a Warcraft II map.', ', bir Warcraft II haritası.') : v === 19 ? t(', a Beyond the Dark Portal map.', ', bir Beyond the Dark Portal haritası.')
        : t('; Warcraft II maps use 17 and Beyond the Dark Portal maps 19.', '; Warcraft II haritaları 17, Beyond the Dark Portal haritaları 19 kullanır.'));
    } else if (s.name === 'DESC') {
      const txt = text(b, d, d + Math.min(k, 32));
      say = (txt ? t(`The description is “${txt}”.`, `Açıklama: “${txt}”.`) : t('The description is empty.', 'Açıklama boş.'))
        + (s.n === 32 ? '' : t(' The format gives DESC 32 bytes.', ' Biçim DESC için 32 byte öngörür.'));
    } else if (s.name === 'OWNR' || s.name === 'SIDE') {
      say = k ? players(d, Math.min(k, 8), s.name === 'OWNR' ? owner : race) : missing(16);
    } else if (s.name === 'ERA' || s.name === 'ERAX') {
      say = k < 2 ? missing(2) : t(`Tileset ${r.u16(d)}, ${era(r.u16(d))}`, `Karo seti ${r.u16(d)}, ${era(r.u16(d))}`)
        + (s.name === 'ERAX' ? t('; game version 1.33 uses ERAX instead of ERA when it is present, earlier versions ignore it.', '; oyunun 1.33 sürümü ERAX varsa ERA yerine onu kullanır, önceki sürümler onu yok sayar.') : '.');
    } else if (s.name === 'DIM') {
      const dw = k < 4 ? 0 : r.u16(d), dh = k < 4 ? 0 : r.u16(d + 2);
      say = k < 4 ? missing(4) : t(`The map is ${dw} × ${dh} = ${num(dw * dh)} tiles; each tile map needs one entry per tile.`, `Harita ${dw} × ${dh} = ${num(dw * dh)} karo; her karo haritası karo başına bir giriş tutar.`)
        + (s !== dimSec && k >= 4 ? t(` An earlier DIM gave ${w} × ${h}; this tour checks the maps against that one.`, ` Daha önceki bir DIM ${w} × ${h} veriyordu; bu tur haritaları onunla karşılaştırır.`) : '');
    } else if (s.name === 'SGLD' || s.name === 'SLBR' || s.name === 'SOIL') {
      const what = s.name === 'SGLD' ? t('gold', 'altın') : s.name === 'SLBR' ? t('lumber', 'kereste') : t('oil', 'petrol');
      say = k < 2 ? missing(2) : t(`One 16-bit word per player slot; player 1 starts with ${num(r.u16(d))} ${what}.`, `Oyuncu yuvası başına bir 16 bitlik word; oyuncu 1 için başlangıç değeri ${num(r.u16(d))} ${what}.`);
    } else if (PER_TILE[s.name]) {
      const per = PER_TILE[s.name]!;
      const need = w * h * per;
      say = t(...desc[s.name]!) + ' ' + (!dimSec ? t(`No DIM section gives the map size, so the length ${num(s.n)} cannot be checked.`, `Harita boyutunu veren bir DIM bölümü yok; bu yüzden ${num(s.n)} uzunluğu denetlenemez.`)
        : `${w} × ${h} × ${per} = ${num(need)} ` + (need === s.n ? t('bytes, exactly the section length.', 'byte; bölüm uzunluğuyla tam olarak aynı.') : t(`bytes, but the section length is ${num(s.n)}.`, `byte; ama bölüm uzunluğu ${num(s.n)}.`)));
    } else if (s.name === 'UNIT') {
      const all = Math.floor(s.n / 8), have = Math.floor(k / 8), rem = s.n % 8;
      step(s.p, 8, head + (all ? t(`${num(s.n)} / 8 = ${num(all)} unit record${all === 1 ? '' : 's'} of 8 bytes: x, y, type, owner and value.`, `${num(s.n)} / 8 = ${num(all)} birim kaydı, her biri 8 byte: x, y, tür, sahip ve değer.`) : t('No unit records.', 'Hiç birim kaydı yok.'))
        + (rem ? t(` ${size(t, rem)} ${rem === 1 ? 'is' : 'are'} left over.`, ` ${size(t, rem)} artıyor.`) : '') + ends(s));
      if (have) step(d, 8, unit(1, d));
      if (have > 1) step(d + (have - 1) * 8, 8, (have === 3 ? t('Unit 2 is read the same way. ', '2. birim de aynı yolla okunur. ') : have > 3 ? t(`Units 2 to ${num(have - 1)} are read the same way. `, `2. birimden ${num(have - 1)}. birime kadar hepsi aynı yolla okunur. `) : '') + unit(have, d + (have - 1) * 8)
        + (have < all ? t(` The file ends after ${num(have)} of the ${num(all)} records.`, ` Dosya ${num(all)} kaydın ${num(have)} tanesinden sonra bitiyor.`) : ''));
      continue;
    } else {
      say = (desc[s.name] ? t(...desc[s.name]!) + ' ' : t('A section this page does not know. ', 'Bu sayfanın tanımadığı bir bölüm. '))
        + t(`Skip its ${size(t, s.n)} by the length.`, `Uzunluğuna bakarak ${size(t, s.n)} veriyi atla.`);
    }
    step(s.p, 8 + s.n, head + say + ends(s));
  }
  if (stop === 'head') step(p, len - p, t(`The file ends at ${hx(len)}, inside the 8-byte header of the next section.`, `Dosya ${hx(len)} konumunda, sonraki bölümün 8 byte’lık başlığının içinde bitiyor.`));
  if (stop === 'junk') step(p, len - p, t(`The ${size(t, len - p)} at ${hx(p)} do not start with a section name, so the walk stops there.`, `${hx(p)} konumundaki ${size(t, len - p)} bir bölüm adıyla başlamıyor; okuma orada durur.`));
  return dimSec && [w, h];
}

export function pud(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);

  const desc: Record<string, [string, string]> = {
    TYPE: ['File type tag: identifies the file as a Warcraft II map.', 'Dosya türü etiketi: dosyayı Warcraft II haritası olarak tanıtır.'],
    VER: ['Map format version.', 'Harita biçimi sürümü.'],
    DESC: ['The map description shown when the map is picked.', 'Harita seçilirken gösterilen harita açıklaması.'],
    OWNR: ['Who controls each of the 16 player slots.', '16 oyuncu yuvasının her birini kimin yönettiği.'],
    ERA: ['Terrain tileset.', 'Arazi karo seti.'],
    ERAX: ['Optional terrain tileset; game version 1.33 uses it instead of ERA, earlier versions ignore it.', 'İsteğe bağlı arazi karo seti; oyunun 1.33 sürümü ERA yerine bunu kullanır, önceki sürümler yok sayar.'],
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
  const race = (x: number) => [t('human', 'insan'), t('orc', 'ork'), t('neutral', 'tarafsız')][x] ?? t('neutral', 'tarafsız');
  const era = (x: number) => [t('forest', 'orman'), t('winter', 'kış'), t('wasteland', 'çorak arazi'), t('swamp', 'bataklık')][x] ?? (x < 256 ? t('forest', 'orman') : t('unknown', 'bilinmiyor'));
  const unitName: Record<number, [string, string]> = {
    0x00: ['footman', 'piyade'], 0x01: ['grunt', 'grunt'], 0x02: ['peasant', 'köylü'], 0x03: ['peon', 'peon'],
    0x5c: ['gold mine', 'altın madeni'], 0x5d: ['oil patch', 'petrol alanı'], 0x5e: ['human start location', 'insan başlangıç noktası'], 0x5f: ['orc start location', 'ork başlangıç noktası'],
  };
  const dim = tour(b, B, desc, owner, race, era, unitName);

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
    // a tile map holds one entry per tile of the map
    else if (dim && Object.hasOwn(PER_TILE, name) && len !== dim[0] * dim[1] * PER_TILE[name]!) B.bad();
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
      perPlayer(t('Player race', 'Oyuncu ırkı'), race, t('0 human, 1 orc, 2 and up neutral.', '0 insan, 1 ork, 2 ve üstü tarafsız.'));
    } else if (name === 'ERA' || name === 'ERAX') {
      word(t('Terrain', 'Arazi'), (x) => `${x} (${era(x)})`, t('0 forest, 1 winter, 2 wasteland, 3 swamp; 4 to 255 also show as forest.', '0 orman, 1 kış, 2 çorak arazi, 3 bataklık; 4 ile 255 arası da orman olarak görünür.'));
    } else if (name === 'DIM') {
      word(t('Map width', 'Harita genişliği'), (x) => t(`${x} tiles`, `${x} karo`), t('Width in 32-pixel tiles: 32, 64, 96 or 128.', '32 piksellik karo cinsinden genişlik: 32, 64, 96 ya da 128.'));
      word(t('Map height', 'Harita yüksekliği'), (x) => t(`${x} tiles`, `${x} karo`));
    } else if (name === 'MTXM' && z > q) {
      q = B.add(q, z - q, 'dat', t('Tile map', 'Karo haritası'), t(`${(z - q) >> 1} tiles`, `${(z - q) >> 1} karo`), t(...desc.MTXM!));
    } else if (name === 'UNIT') {
      const count = Math.floor((z - q) / 8);
      for (let i = 0; i < Math.min(count, MAX_UNITS); i++) {
        q = B.add(q, 4, 'dat', t('Unit position', 'Birim konumu'), `(${r.u16(q)}, ${r.u16(q + 2)})`, t('X and Y in tiles, 16-bit each.', 'Karo cinsinden X ve Y, her biri 16 bit.'));
        if (dim && (r.u16(q - 4) >= dim[0] || r.u16(q - 2) >= dim[1])) B.bad('warn');
        const ty = b[q]!;
        const un = unitName[ty];
        q = B.add(q, 1, 'hdr', t('Unit type', 'Birim türü'), un ? `${hx(ty)} (${t(...un)})` : hx(ty), t('Unit type number, such as 0x5C gold mine, 0x5D oil patch, 0x5E and 0x5F human and orc start locations.', 'Birim türü numarası; örneğin 0x5C altın madeni, 0x5D petrol alanı, 0x5E ve 0x5F insan ve ork başlangıç noktaları.'));
        q = B.add(q, 1, 'hdr', t('Unit owner', 'Birim sahibi'), slot(b[q]! & 15, t) + (b[q]! > 15 ? ` (${hx(b[q]!)})` : ''), t('Player slot 0-15; 15 is the neutral player.', '0-15 oyuncu yuvası; 15 tarafsız oyuncudur.'));
        const v = r.u16(q);
        const res = ty === 0x5c ? t(`${v} (${v * 2500} gold)`, `${v} (${v * 2500} altın)`) : holds(ty) ? t(`${v} (${v * 2500} oil)`, `${v} (${v * 2500} petrol)`) : v === 0 ? t('0 (passive)', '0 (pasif)') : v === 1 ? t('1 (active)', '1 (aktif)') : String(v);
        q = B.add(q, 2, 'hdr', t('Unit value', 'Birim değeri'), res, t('For a gold mine, oil patch or oil well (0x56, 0x57) the resources divided by 2500; for other units 0 passive, 1 active.', 'Altın madeni, petrol alanı ya da petrol kuyusunda (0x56, 0x57) 2500’e bölünmüş kaynak miktarı; diğer birimlerde 0 pasif, 1 aktif.'));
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
