import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_CHUNKS = 20_000;

/** UDIF: the 512-byte "koly" trailer at the very end of the file. */
export const dmgMatch = (b: Uint8Array) => b.length >= 512 && at(b, b.length - 512, 'koly') && ((b[b.length - 508]! << 24) | (b[b.length - 507]! << 16) | (b[b.length - 506]! << 8) | b[b.length - 505]!) === 4;

const CHUNK = (t: T): Record<number, string> => ({
  0: t('zero fill', 'sıfır doldurma'), 1: t('raw', 'ham'), 2: t('ignored (free space)', 'yok sayılan (boş alan)'),
  0x80000004: 'ADC', 0x80000005: 'zlib', 0x80000006: 'bzip2', 0x80000007: 'LZFSE', 0x80000008: 'LZMA',
  0x7ffffffe: t('comment', 'yorum'), 0xffffffff: t('end', 'son'),
});
const VARIANT: Record<number, string> = { 1: 'device image', 2: 'partition image' };

interface Chunk {
  type: number;
  sector: number;
  sectors: number;
  off: number;
  len: number;
  part: string;
}

/** The blkx entries of the XML property list: each partition's name and its chunk table (a base64 "mish" block). */
function chunks(xml: string): Chunk[] {
  const out: Chunk[] = [];
  const blkx = /<key>blkx<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(xml)?.[1] ?? '';
  for (const d of blkx.match(/<dict>[\s\S]*?<\/dict>/g) ?? []) {
    const name = /<key>(?:CFName|Name)<\/key>\s*<string>([^<]*)<\/string>/.exec(d)?.[1] ?? '?';
    const data = /<key>Data<\/key>\s*<data>([^<]*)<\/data>/.exec(d)?.[1];
    if (!data) continue;
    let m: Uint8Array;
    try {
      m = Uint8Array.from(atob(data.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
    } catch {
      continue;
    }
    if (m.length < 204 || !at(m, 0, 'mish')) continue;
    const r = reader(m, false);
    const first = Number(r.big(8));
    const base = Number(r.big(24));
    const n = r.u32(200);
    for (let i = 0; i < n && 204 + 40 * (i + 1) <= m.length && out.length < MAX_CHUNKS; i++) {
      const o = 204 + 40 * i;
      out.push({ type: r.u32(o), sector: first + Number(r.big(o + 8)), sectors: Number(r.big(o + 16)), off: base + Number(r.big(o + 24)), len: Number(r.big(o + 32)), part: name.replace(/&amp;/g, '&') });
    }
  }
  return out;
}

export function dmg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const k = b.length - 512;
  if (k < 0) {
    B.group(t('Data', 'Veri'));
    B.add(0, b.length, 'dat', t('Data', 'Veri'), by(b.length));
    return;
  }
  const dfo = Number(r.big(k + 24));
  const dfl = Number(r.big(k + 32));
  const xo = Number(r.big(k + 216));
  const xl = Number(r.big(k + 224));
  const C = CHUNK(t);

  // Data fork: compressed chunks listed by the blkx tables
  const xmlOk = xl > 0 && xo + xl <= k;
  const list = xmlOk ? chunks(new TextDecoder().decode(b.subarray(xo, xo + xl))) : [];
  let mapped = 0;
  for (const c of list) {
    if (!c.len) continue;
    const o = dfo + c.off;
    if (o < 0 || o >= k) continue;
    B.group(t(`Partition ${c.part}`, `Bölüm ${c.part}`));
    B.add(o, Math.min(c.len, k - o), 'dat', t(`Chunk · ${C[c.type] ?? hx(c.type)}`, `Parça · ${C[c.type] ?? hx(c.type)}`), t(`${by(c.len)} → sectors ${c.sector}–${c.sector + c.sectors - 1} (${by(c.sectors * 512)})`, `${by(c.len)} → ${c.sector}–${c.sector + c.sectors - 1}. sektörler (${by(c.sectors * 512)})`), mapped++ ? '' : t('One run of the disk image: its compression, the 512-byte sectors it expands to, and its bytes in the data fork.', 'Disk kalıbının bir parçası: sıkıştırması, açıldığı 512 byte’lık sektörler ve veri çatalındaki byte’ları.'));
  }
  if (!mapped && dfl > 0 && dfo < k) {
    B.group(t('Data fork', 'Veri çatalı'));
    B.add(dfo, Math.min(dfl, k - dfo), 'dat', t('Data fork', 'Veri çatalı'), by(dfl), t('The disk image itself, compressed chunk by chunk.', 'Parça parça sıkıştırılmış disk kalıbının kendisi.'));
  }

  if (xmlOk) {
    B.group(t('Property list', 'Özellik listesi'));
    B.add(xo, xl, 'str', t('XML property list', 'XML özellik listesi'), t(`${list.length} chunks in ${new Set(list.map((c) => c.part)).size} partitions`, `${new Set(list.map((c) => c.part)).size} bölümde ${list.length} parça`), t('resource-fork → blkx: one entry per partition with its name and a base64 "mish" table of chunks (type, sectors, offset, length); plst and other resources follow.', 'resource-fork → blkx: her bölüm için adı ve base64 kodlu bir "mish" parça tablosu (tür, sektörler, konum, uzunluk) içeren bir kayıt; plst ve diğer kaynaklar ardından gelir.'));
  }

  B.group(t('koly trailer', 'koly kapanışı'));
  const q = (n: number) => k + n;
  const s = (o: number, n: number, k2: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B.add(q(o), n, k2, name, val, desc);
  s(0, 4, 'sig', t('Signature', 'İmza'), 'koly', t('UDIF trailer: the last 512 bytes of every compressed .dmg.', 'UDIF kapanışı: her sıkıştırılmış .dmg’nin son 512 byte’ı.'));
  s(4, 4, 'hdr', t('Version', 'Sürüm'), r.u32(q(4)));
  s(8, 4, 'len', t('Header size', 'Başlık boyutu'), by(r.u32(q(8))));
  const fl = r.u32(q(12));
  s(12, 4, 'hdr', t('Flags', 'Bayraklar'), hx(fl) + (fl & 1 ? ' flattened' : '') + (fl & 4 ? ' internet-enabled' : ''));
  B.bits([
    { at: 0, name: t('Flattened', 'Düzleştirilmiş'), desc: t('kUDIFFlagsFlattened: data and resources live in the data fork, with no resource fork.', 'kUDIFFlagsFlattened: veri ve kaynaklar veri çatalında; kaynak çatalı yok.') },
    { at: 2, name: t('Internet-enabled', 'İnternet etkin'), desc: t('kUDIFFlagsInternetEnabled: the image is opened, copied out and trashed automatically after download.', 'kUDIFFlagsInternetEnabled: kalıp indirildikten sonra kendiliğinden açılır, içeriği kopyalanır ve çöpe atılır.') },
  ], false);
  s(16, 8, 'hdr', t('Running data fork offset', 'Akan veri çatalı konumu'), hx(Number(r.big(q(16)))));
  s(24, 8, 'hdr', t('Data fork offset', 'Veri çatalı konumu'), hx(dfo));
  s(32, 8, 'len', t('Data fork length', 'Veri çatalı uzunluğu'), by(dfl));
  s(40, 8, 'hdr', t('Resource fork offset', 'Kaynak çatalı konumu'), hx(Number(r.big(q(40)))));
  s(48, 8, 'len', t('Resource fork length', 'Kaynak çatalı uzunluğu'), by(Number(r.big(q(48)))));
  s(56, 4, 'hdr', t('Segment number', 'Bölüt numarası'), r.u32(q(56)));
  s(60, 4, 'hdr', t('Segment count', 'Bölüt sayısı'), r.u32(q(60)));
  s(64, 16, 'hdr', t('Segment ID', 'Bölüt kimliği'), Array.from(b.subarray(q(64), q(80)), (x) => x.toString(16).padStart(2, '0')).join(''));
  const ck = (o: number, name: string) => {
    const ty = r.u32(q(o));
    const bits = r.u32(q(o + 4));
    s(o, 8, 'hdr', t(`${name} type`, `${name} türü`), `${ty} · ${{ 0: t('none', 'yok'), 2: 'CRC-32' }[ty] ?? '?'}, ${bits} bit`);
    s(o + 8, 128, 'chk', name, ty === 2 ? hx(r.u32(q(o + 8))) : t('not set', 'ayarlanmamış'));
  };
  ck(80, t('Data checksum', 'Veri sağlaması'));
  s(216, 8, 'hdr', t('XML offset', 'XML konumu'), hx(xo));
  s(224, 8, 'len', t('XML length', 'XML uzunluğu'), by(xl));
  s(232, 120, 'hdr', t('Reserved', 'Ayrılmış'), '120 byte');
  ck(352, t('Master checksum', 'Ana sağlama'));
  const v = r.u32(q(488));
  s(488, 4, 'hdr', t('Image variant', 'Kalıp türü'), `${v} · ${VARIANT[v] ?? '?'}`);
  const sc = Number(r.big(q(492)));
  s(492, 8, 'len', t('Sector count', 'Sektör sayısı'), t(`${sc} sectors (${by(sc * 512)} uncompressed)`, `${sc} sektör (sıkıştırılmamış ${by(sc * 512)})`));
  s(500, 12, 'hdr', t('Reserved', 'Ayrılmış'), '12 byte');
}
