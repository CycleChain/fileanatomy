import { at, by, crc32, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/archive';
import { ENTRIES_MAX } from '../core/archive';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const SIG5 = 'Rar!\x1a\x07\x01\x00';
const SIG4 = 'Rar!\x1a\x07\x00';
const MAX_BLOCKS = 20_000;

export const rarMatch = (b: Uint8Array) => at(b, 0, SIG5) || at(b, 0, SIG4);

const TYPES5 = (t: T): Record<number, string> => ({
  1: t('Main archive header', 'Ana arşiv başlığı'), 2: t('File header', 'Dosya başlığı'), 3: t('Service header', 'Hizmet başlığı'),
  4: t('Encryption header', 'Şifreleme başlığı'), 5: t('End of archive', 'Arşiv sonu'),
});
const TYPES4: Record<number, string> = { 0x72: 'Marker', 0x73: 'Main header', 0x74: 'File header', 0x75: 'Comment', 0x76: 'Extra info', 0x77: 'Subblock', 0x78: 'Recovery record', 0x79: 'Authenticity', 0x7a: 'Service header', 0x7b: 'End of archive' };
const METHODS = ['store', 'fastest', 'fast', 'normal', 'good', 'best'];
const OS5 = ['Windows', 'Unix'];

interface Entry5 extends ArchiveEntry {
  /** End of the block, header and data. */
  end: number;
}

/** One RAR5 block at p; B is optional so the entry listing can reuse it. Returns null at a block that cannot be read. */
function block5(b: Uint8Array, p: number, B: Builder | null, t: T): { type: number; end: number; file?: Entry5 } | null {
  const r = reader(b, true);
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  if (p + 7 > b.length) return null;
  let q = p + 4;
  /** RAR5 vint: 7 bits per byte, low first, high bit set on every byte but the last. */
  const vint = (lim: number) => {
    let v = 0;
    for (let i = 0; i < 10; i++) {
      if (q >= lim) throw new RangeError('vint');
      const x = b[q++]!;
      v += (x & 0x7f) * 2 ** (7 * i);
      if (!(x & 0x80)) return v;
    }
    throw new RangeError('vint');
  };
  const field = (lim: number, name: string, k: Parameters<Builder['add']>[2] = 'len', fmt: (v: number) => unknown = (v) => v, desc = '') => {
    const o = q;
    const v = vint(lim);
    add(o, q - o, k, name, fmt(v), desc);
    return v;
  };
  try {
    const crc = r.u32(p);
    const hsize = vint(b.length);
    const hEnd = q + hsize;
    const ok = hEnd <= b.length;
    const good = !ok || crc32(b, p + 4, hEnd) === crc;
    add(p, 4, 'chk', t('Header CRC', 'Başlık CRC’si'), `${hx(crc)}${ok ? ' · ' + (good ? t('valid', 'geçerli') : t('mismatch', 'uyuşmuyor')) : ''}`, t('CRC-32 of the header from the size field to its end.', 'Boyut alanından sonuna kadar başlığın CRC-32’si.'));
    if (!good) B?.bad();
    add(p + 4, q - p - 4, 'len', t('Header size', 'Başlık boyutu'), by(hsize), t('Size of the rest of the header, from the type field; a variable-length integer.', 'Tür alanından itibaren başlığın geri kalanının boyutu; değişken uzunluklu tamsayı.'));
    if (!ok) return null;
    const type = field(hEnd, t('Header type', 'Başlık türü'), 'sig', (v) => `${v} · ${TYPES5(t)[v] ?? '?'}`);
    const flags = field(hEnd, t('Header flags', 'Başlık bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' extra' : '', v & 2 ? ' data' : '', v & 4 ? ' skip-if-unknown' : '', v & 8 ? ' continued-from' : '', v & 16 ? ' continues-in' : ''].join(''));
    const extra = flags & 1 ? field(hEnd, t('Extra area size', 'Ek alan boyutu')) : 0;
    const dsize = flags & 2 ? field(hEnd, t('Data size', 'Veri boyutu'), 'len', by) : 0;
    const bodyEnd = hEnd - extra;
    let file: Entry5 | undefined;
    if (type === 1) {
      field(bodyEnd, t('Archive flags', 'Arşiv bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' volume' : '', v & 2 ? ' volume-number' : '', v & 4 ? ' solid' : '', v & 8 ? ' recovery' : '', v & 16 ? ' locked' : ''].join(''));
    } else if (type === 2 || type === 3) {
      const ff = field(bodyEnd, t('File flags', 'Dosya bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' directory' : '', v & 2 ? ' mtime' : '', v & 4 ? ' crc32' : '', v & 8 ? ' size-unknown' : ''].join(''));
      const size = field(bodyEnd, t('Unpacked size', 'Açılmış boyut'), 'len', by);
      field(bodyEnd, t('Attributes', 'Öznitelikler'), 'hdr', (v) => `${hx(v)} · 0${v.toString(8)}`, t('Windows attributes or a Unix mode, depending on the host OS.', 'Ana işletim sistemine göre Windows öznitelikleri ya da Unix kipi.'));
      if (ff & 2 && q + 4 <= bodyEnd) {
        const s = r.u32(q);
        q = (add(q, 4, 'hdr', t('Modification time', 'Değişiklik zamanı'), `${s} · ${new Date(s * 1000).toISOString().replace('.000Z', 'Z')}`), q + 4);
      }
      if (ff & 4 && q + 4 <= bodyEnd) q = (add(q, 4, 'chk', t('Data CRC', 'Veri CRC’si'), hx(r.u32(q)), t('CRC-32 of the unpacked file.', 'Açılmış dosyanın CRC-32’si.')), q + 4);
      field(bodyEnd, t('Compression', 'Sıkıştırma'), 'hdr', (v) => `v${v & 63}, ${METHODS[(v >> 7) & 7] ?? '?'}${v & 64 ? ', solid' : ''}, dict ${128 << ((v >> 10) & 15)} KB`, t('Algorithm version, solid flag, method 0 (store) to 5 (best), dictionary size.', 'Algoritma sürümü, katı bayrağı, yöntem 0 (saklama) ile 5 (en iyi) arası, sözlük boyutu.'));
      field(bodyEnd, t('Host OS', 'Ana işletim sistemi'), 'hdr', (v) => `${v} · ${OS5[v] ?? '?'}`);
      const nl = field(bodyEnd, t('Name length', 'Ad uzunluğu'));
      if (q + nl > bodyEnd) throw new RangeError('name');
      const name = new TextDecoder().decode(b.subarray(q, q + nl));
      add(q, nl, 'str', type === 2 ? t('Name', 'Ad') : t('Service name', 'Hizmet adı'), name, type === 3 ? t('CMT archive comment, QO quick open, ACL, STM stream, RR recovery record.', 'CMT arşiv yorumu, QO hızlı açma, ACL, STM akış, RR kurtarma kaydı.') : '');
      const o = q;
      q += nl;
      if (type === 2) file = { path: name, size: ff & 8 ? -1 : size, o, dir: (ff & 1) !== 0, end: 0 };
    } else if (type === 5) {
      field(bodyEnd, t('End flags', 'Son bayrakları'), 'hdr', (v) => hx(v) + (v & 1 ? t(' · more volumes', ' · başka ciltler var') : ''));
    } else if (type === 4) {
      add(q, bodyEnd - q, 'hdr', t('Encryption parameters', 'Şifreleme parametreleri'), by(bodyEnd - q), t('Version, flags, KDF count, salt and password check; everything after is encrypted.', 'Sürüm, bayraklar, KDF sayısı, tuz ve parola denetimi; sonrasındaki her şey şifrelidir.'));
      q = bodyEnd;
    }
    if (q < bodyEnd) add(q, bodyEnd - q, 'hdr', t('Other header fields', 'Diğer başlık alanları'), by(bodyEnd - q));
    if (extra) add(bodyEnd, extra, 'dat', t('Extra area', 'Ek alan'), by(extra), t('Records of size, type and data: encryption, hashes (BLAKE2), high-precision times, version, links, owner.', 'Boyut, tür ve veri kayıtları: şifreleme, özetler (BLAKE2), yüksek hassasiyetli zamanlar, sürüm, bağlar, sahip.'));
    const end = Math.min(hEnd + dsize, b.length);
    if (dsize) add(hEnd, end - hEnd, 'dat', type === 2 ? t('File data', 'Dosya verisi') : t('Service data', 'Hizmet verisi'), by(dsize) + (hEnd + dsize > b.length ? t(' · TRUNCATED', ' · KESİK') : ''));
    if (file) file.end = end;
    return { type, end, file };
  } catch {
    return null;
  }
}

/** RAR4 block: CRC16, type, flags, header size, then ADD_SIZE when flag 0x8000 is set. */
function block4(b: Uint8Array, p: number, B: Builder | null, t: T): { type: number; end: number; file?: ArchiveEntry } | null {
  const r = reader(b, true);
  if (p + 7 > b.length) return null;
  const type = b[p + 2]!;
  const flags = r.u16(p + 3);
  const hsize = r.u16(p + 5);
  if (hsize < 7 || p + hsize > b.length) return null;
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  add(p, 2, 'chk', t('Header CRC', 'Başlık CRC’si'), hx(r.u16(p)), t('Low 16 bits of the CRC-32 of the header from the type byte.', 'Tür byte’ından itibaren başlığın CRC-32’sinin düşük 16 biti.'));
  add(p + 2, 1, 'sig', t('Header type', 'Başlık türü'), `${hx(type)} · ${TYPES4[type] ?? '?'}`);
  add(p + 3, 2, 'hdr', t('Header flags', 'Başlık bayrakları'), hx(flags));
  add(p + 5, 2, 'len', t('Header size', 'Başlık boyutu'), by(hsize));
  let q = p + 7;
  let data = 0;
  let file: ArchiveEntry | undefined;
  if (type === 0x74 && hsize >= 32) {
    data = r.u32(q);
    add(q, 4, 'len', t('Packed size', 'Paketli boyut'), by(data));
    add(q + 4, 4, 'len', t('Unpacked size', 'Açılmış boyut'), by(r.u32(q + 4)));
    add(q + 8, 1, 'hdr', t('Host OS', 'Ana işletim sistemi'), b[q + 8]);
    add(q + 9, 4, 'chk', t('File CRC', 'Dosya CRC’si'), hx(r.u32(q + 9)));
    add(q + 13, 4, 'hdr', t('DOS time', 'DOS zamanı'), hx(r.u32(q + 13)));
    add(q + 17, 1, 'hdr', t('Unpack version', 'Açma sürümü'), b[q + 17]! / 10);
    add(q + 18, 1, 'hdr', t('Method', 'Yöntem'), `${hx(b[q + 18]!)} · ${METHODS[b[q + 18]! - 0x30] ?? '?'}`);
    const nl = r.u16(q + 19);
    add(q + 19, 2, 'len', t('Name length', 'Ad uzunluğu'), nl);
    add(q + 21, 4, 'hdr', t('Attributes', 'Öznitelikler'), hx(r.u32(q + 21)));
    q += 25;
    if (flags & 0x100 && q + 8 <= p + hsize) {
      add(q, 8, 'len', t('High sizes', 'Yüksek boyutlar'), t('upper 32 bits of both sizes', 'iki boyutun üst 32 biti'));
      data += r.u32(q) * 2 ** 32;
      q += 8;
    }
    const n = Math.min(nl, p + hsize - q);
    const raw = b.subarray(q, q + n);
    const z = raw.indexOf(0); // a zero byte separates the OEM name from its Unicode encoding
    const name = new TextDecoder().decode(z >= 0 ? raw.subarray(0, z) : raw).replace(/\\/g, '/');
    add(q, n, 'str', t('Name', 'Ad'), name);
    file = { path: name, size: r.u32(p + 11), o: q, dir: (flags & 0xe0) === 0xe0 };
  } else if (flags & 0x8000 && hsize >= 11) {
    data = r.u32(q);
    add(q, 4, 'len', t('Added size', 'Ek boyut'), by(data));
  }
  const end = Math.min(p + hsize + data, b.length);
  if (data) add(p + hsize, end - (p + hsize), 'dat', type === 0x74 ? t('File data', 'Dosya verisi') : t('Block data', 'Blok verisi'), by(data));
  return { type, end: Math.max(end, p + hsize), file };
}

export function rar(b: Uint8Array, B: Builder) {
  const { t } = B;
  const v5 = at(b, 0, SIG5);
  const sl = v5 ? 8 : 7;
  B.group(t('Signature', 'İmza'));
  if (b.length < sl) return;
  B.add(0, sl, 'sig', t('Signature', 'İmza'), v5 ? 'Rar!\\x1A\\x07\\x01\\x00 · RAR 5' : 'Rar!\\x1A\\x07\\x00 · RAR 1.5–4', t('RAR 5 adds a 01 byte before the final 00; older archives use the 7-byte form.', 'RAR 5 son 00’dan önce bir 01 byte’ı ekler; eski arşivler 7 byte’lık biçimi kullanır.'));
  let p = sl;
  const T5 = TYPES5(t);
  for (let n = 0; p < b.length && n < MAX_BLOCKS; n++) {
    let type = -1;
    if (v5) {
      // the header type sits after the CRC and the header-size vint
      let q = p + 4;
      while (q < b.length && b[q]! & 0x80) q++;
      type = b[q + 1] ?? -1;
      B.group(T5[type] ?? t('Block', 'Blok'));
    } else B.group(TYPES4[b[p + 2] ?? -1] ?? t('Block', 'Blok'));
    const blk = v5 ? block5(b, p, B, t) : block4(b, p, B, t);
    if (!blk || blk.end <= p) break;
    p = blk.end;
    if (v5 && blk.type === 4) break; // the rest is encrypted
    if (blk.type === (v5 ? 5 : 0x7b)) break;
  }
  if (p < b.length) {
    B.group(t('Remaining data', 'Kalan veri'));
    B.add(p, b.length - p, 'dat', t('Unread data', 'Okunmamış veri'), by(b.length - p), t('Encrypted headers, data after the end block, or a block this site cannot read.', 'Şifreli başlıklar, son bloktan sonraki veri ya da bu sitenin okuyamadığı bir blok.'));
  }
}

/** File list from the file headers. */
export function rarEntries(b: Uint8Array): ArchiveEntry[] {
  if (!rarMatch(b)) return [];
  const v5 = at(b, 0, SIG5);
  const out: ArchiveEntry[] = [];
  const t: T = (en) => en;
  let p = v5 ? 8 : 7;
  for (let n = 0; p < b.length && n < MAX_BLOCKS && out.length < ENTRIES_MAX; n++) {
    const blk = v5 ? block5(b, p, null, t) : block4(b, p, null, t);
    if (!blk || blk.end <= p) break;
    if (blk.file) out.push({ path: blk.file.path, size: blk.file.size, o: blk.file.o, dir: blk.file.dir });
    p = blk.end;
    if (blk.type === (v5 ? 5 : 0x7b) || (v5 && blk.type === 4)) break;
  }
  return out;
}
