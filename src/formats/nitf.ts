import { at, by, hx, reader } from '../core/bytes';
import { size, type Builder, type Kind } from '../core/model';

/** NITF 2.1 and its NATO twin NSIF 1.0 share one layout (MIL-STD-2500C, STANAG 4545). */
const VERSIONS = ['NITF02.10', 'NSIF01.00'];
/** Fixed fields of a file header with no segments: FHDR through XHDL. */
const MIN_HL = 388;

export function nitfMatch(b: Uint8Array) {
  if (!VERSIONS.some((v) => at(b, 0, v))) return false;
  // CLEVEL is two digits and STYPE is always "BF01"
  return b.length < 15 || (b[9]! >= 0x30 && b[9]! <= 0x39 && b[10]! >= 0x30 && b[10]! <= 0x39 && at(b, 11, 'BF01'));
}

const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : 0);
const date = (s: string) => (/^\d{14}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12)}` : s);

export function nitf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  let p = 0;
  /** One fixed-width ASCII field; returns its trimmed text. `code` is the field's mnemonic in the standard. */
  const f = (code: string, n: number, k: Kind, name: string, desc = '', fmt?: (v: string) => string) => {
    const v = r.str(p, n).trim();
    B.add(p, n, k, name, fmt ? fmt(v) : v, desc ? `${code}: ${desc}` : code);
    p += n;
    return v;
  };
  /** A count or length field just read: zero-padded digits only; anything else counts as 0 and is marked wrong. */
  const int = (v: string) => {
    if (p <= b.length && !/^\d+$/.test(v)) B.bad();
    return num(v);
  };
  const len = (v: string) => by(num(v));
  const px = (v: string) => `${num(v)} px`;
  const yn = (m: Record<string, string>) => (v: string) => (m[v] ? `${v} (${m[v]})` : v);

  let ended = false;
  /** Set while a segment the tour summarises is parsed. */
  let quiet = false;
  /** A tour step; the first one the file cannot hold ends the tour by saying where the file stops. */
  const step = (o: number, n: number, say: string, what: string) => {
    if (ended || quiet) return;
    if (o + Math.max(n, 1) <= b.length) return B.step(o, n, say);
    ended = true;
    B.step(Math.min(o, b.length - 1), n, o < b.length
      ? t(`The file ends at ${hx(b.length)}, ${size(t, o + n - b.length)} short of the end of ${what} at ${hx(o)}.`, `Dosya ${hx(b.length)} konumunda biter; ${hx(o)} konumundaki ${what} için ${size(t, o + n - b.length)} eksik.`)
      : t(`The file ends at ${hx(b.length)}, before ${what} at ${hx(o)}.`, `Dosya ${hx(b.length)} konumunda, ${hx(o)} konumundaki ${what} başlamadan biter.`));
  };
  const list = (xs: string[], and: string) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${and} ${xs.at(-1)}`);
  const plural = (n: number, w: string) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;

  const classes = { U: t('unclassified', 'tasnif dışı'), R: t('restricted', 'hizmete özel'), C: t('confidential', 'özel'), S: t('secret', 'gizli'), T: t('top secret', 'çok gizli') };
  /** The 167-byte security block every header and subheader carries; `x` is its mnemonic prefix (FS, IS, TS, …). */
  const security = (x: string) => {
    f(x + 'CLAS', 1, 'hdr', t('Security classification', 'Güvenlik sınıfı'), t('U, R, C, S or T.', 'U, R, C, S ya da T.'), yn(classes));
    f(x + 'CLSY', 2, 'hdr', t('Classification system', 'Sınıflandırma sistemi'), t('Country code of the system the classification follows; blank when unclassified.', 'Sınıflandırmanın izlediği sistemin ülke kodu; gizli değilse boş.'));
    f(x + 'CODE', 11, 'str', t('Codewords', 'Kod sözcükleri'));
    f(x + 'CTLH', 2, 'str', t('Control and handling', 'Denetim ve işleme'));
    f(x + 'REL', 20, 'str', t('Release instructions', 'Dağıtım talimatı'));
    f(x + 'DCTP', 2, 'hdr', t('Declassification type', 'Gizlilik kaldırma türü'));
    f(x + 'DCDT', 8, 'hdr', t('Declassification date', 'Gizlilik kaldırma tarihi'));
    f(x + 'DCXM', 4, 'hdr', t('Declassification exemption', 'Gizlilik kaldırma istisnası'));
    f(x + 'DG', 1, 'hdr', t('Downgrade', 'Derece düşürme'));
    f(x + 'DGDT', 8, 'hdr', t('Downgrade date', 'Derece düşürme tarihi'));
    f(x + 'CLTX', 43, 'str', t('Classification text', 'Sınıflandırma metni'));
    f(x + 'CATP', 1, 'hdr', t('Classification authority type', 'Sınıflandırma makamı türü'));
    f(x + 'CAUT', 40, 'str', t('Classification authority', 'Sınıflandırma makamı'));
    f(x + 'CRSN', 1, 'hdr', t('Classification reason', 'Sınıflandırma nedeni'));
    f(x + 'SRDT', 8, 'hdr', t('Security source date', 'Güvenlik kaynağı tarihi'));
    f(x + 'CTLN', 15, 'str', t('Security control number', 'Güvenlik denetim numarası'));
  };
  /** A length-prefixed extension block (user-defined or extended data, holding TREs): length, overflow pointer, data. */
  const ext = (code: string, name: string) => {
    const n = int(f(code + 'L', 5, 'len', t(`${name} length`, `${name} uzunluğu`), t('0 when the block is absent; else 3 bytes of overflow pointer plus the TREs.', 'Blok yoksa 0; değilse 3 byte taşma işaretçisi ve TRE’ler.'), len));
    if (n < 3) return n;
    f(code + 'OFL', 3, 'hdr', t(`${name} overflow`, `${name} taşması`), t('Number of the DES that holds TREs that did not fit; 000 when none.', 'Sığmayan TRE’leri tutan DES’in numarası; yoksa 000.'));
    B.add(p, n - 3, 'dat', name, by(n - 3), t('Tagged record extensions: a 6-character tag, a 5-digit length, then the data.', 'Etiketli kayıt uzantıları: 6 karakterlik etiket, 5 basamaklı uzunluk, ardından veri.'));
    p += n - 3;
    return n;
  };

  B.group(t('File header', 'Dosya başlığı'));
  f('FHDR', 4, 'sig', t('File profile name', 'Dosya profili adı'), t('NITF, or NSIF for the NATO profile.', 'NITF ya da NATO profili için NSIF.'));
  f('FVER', 5, 'sig', t('File version', 'Dosya sürümü'), t('02.10 for NITF 2.1, 01.00 for NSIF 1.0.', 'NITF 2.1 için 02.10, NSIF 1.0 için 01.00.'));
  const levels: Record<string, [string, string]> = { '03': ['2048', '50 MB'], '05': ['8192', '1 GB'], '06': ['65 536', '2 GB'], '07': ['99 999 999', '10 GB'] };
  const ver = r.str(0, 9);
  step(0, 9, ver === 'NITF02.10' ? t('Read the first 9 bytes: NITF02.10, so this is NITF 2.1 and the header fields that follow have fixed widths.', 'İlk 9 byte’ı oku: NITF02.10, yani bu bir NITF 2.1 dosyası ve ardından gelen başlık alanlarının genişliği sabit.')
    : ver === 'NSIF01.00' ? t('Read the first 9 bytes: NSIF01.00, so this is NSIF 1.0, the NATO profile with the layout of NITF 2.1; the header fields that follow have fixed widths.', 'İlk 9 byte’ı oku: NSIF01.00, yani bu NITF 2.1 düzenini kullanan NATO profili NSIF 1.0; ardından gelen başlık alanlarının genişliği sabit.')
    : t(`The first 9 bytes are “${ver}”, neither NITF02.10 nor NSIF01.00.`, `İlk 9 byte “${ver}”; ne NITF02.10 ne de NSIF01.00.`), t('the profile and version', 'profil ve sürüm'));
  const cl = f('CLEVEL', 2, 'hdr', t('Complexity level', 'Karmaşıklık düzeyi'), t('The smallest reader class that must handle the file: it bounds image size, file size and segment counts.', 'Dosyayı işlemesi gereken en küçük okuyucu sınıfı: görüntü boyutunu, dosya boyutunu ve bölüm sayılarını sınırlar.'), (v) => {
    const l = levels[v];
    return l ? t(`${v} (up to ${l[0]} × ${l[0]} px, under ${l[1]})`, `${v} (en fazla ${l[0]} × ${l[0]} px, ${l[1]}’tan küçük)`) : v === '09' ? t('09 (beyond level 07)', '09 (07 düzeyinin ötesi)') : v;
  });
  const st = f('STYPE', 4, 'sig', t('Standard type', 'Standart türü'), t('Always BF01: the ISO/IEC 12087-5 Basic Image Interchange Format.', 'Her zaman BF01: ISO/IEC 12087-5 Temel Görüntü Değişim Biçimi.'));
  const lv = levels[cl];
  step(9, 6, t(`CLEVEL ${cl}`, `CLEVEL ${cl}`)
    + (lv ? t(`: this level allows images up to ${lv[0]} × ${lv[0]} pixels and files smaller than ${lv[1]}.`, `: bu düzey en fazla ${lv[0]} × ${lv[0]} piksellik görüntülere ve ${lv[1]}’tan küçük dosyalara izin verir.`) : cl === '09' ? t(': the file goes past at least one limit of level 07, such as its 10 GB file size, but stays within the standard.', ': dosya 07 düzeyinin 10 GB’lık dosya boyutu gibi en az bir sınırını aşar, ama standardın sınırları içinde kalır.') : '.')
    + (st === 'BF01' ? t(' STYPE is BF01, as always.', ' STYPE her zamanki gibi BF01.') : t(` STYPE is “${st}”, not the BF01 the standard requires.`, ` STYPE “${st}”; standardın istediği BF01 değil.`)), t('CLEVEL and STYPE', 'CLEVEL ve STYPE'));
  const sc = r.str(119, 1);
  const scName = (classes as Record<string, string>)[sc];
  step(119, 1, t(`Skip OSTAID, FDT and FTITLE to the 167-byte file security block. FSCLAS at 0x77 is ${sc}${scName ? ` (${scName})` : ', not one of U, R, C, S or T'}.`, `OSTAID, FDT ve FTITLE alanlarını atlayıp 167 byte’lık dosya güvenlik bloğuna geç. 0x77 konumundaki FSCLAS ${sc}${scName ? ` (${scName})` : '; U, R, C, S ya da T değil'}.`), 'FSCLAS');
  f('OSTAID', 10, 'str', t('Originating station', 'Kaynak istasyon'), t('Identifies the system or station that made the file.', 'Dosyayı üreten sistemi ya da istasyonu tanımlar.'));
  f('FDT', 14, 'hdr', t('File date and time', 'Dosya tarihi ve saati'), t('CCYYMMDDhhmmss in UTC.', 'UTC olarak CCYYMMDDhhmmss.'), date);
  f('FTITLE', 80, 'str', t('File title', 'Dosya başlığı metni'));
  if (p > b.length) return B.short(b.length);

  B.group(t('File security', 'Dosya güvenliği'));
  security('FS');
  f('FSCOP', 5, 'hdr', t('File copy number', 'Dosya kopya numarası'), t('00000 when copies are not tracked.', 'Kopyalar izlenmiyorsa 00000.'));
  f('FSCPYS', 5, 'hdr', t('Number of copies', 'Kopya sayısı'));
  const enc = f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'), t('0: not encrypted; the only value the standard defines.', '0: şifresiz; standardın tanımladığı tek değer.'), yn({ '0': t('not encrypted', 'şifresiz') }));
  step(p - 1, 1, enc === '0'
    ? t(`Skip the rest of the security block and the copy numbers to ENCRYP at ${hx(p - 1)}: 0, the file is not encrypted.`, `Güvenlik bloğunun kalanını ve kopya numaralarını atlayıp ${hx(p - 1)} konumundaki ENCRYP alanına geç: 0, dosya şifresiz.`)
    : t(`Skip the rest of the security block and the copy numbers to ENCRYP at ${hx(p - 1)}: “${enc}”, but 0 is the only value the standard defines.`, `Güvenlik bloğunun kalanını ve kopya numaralarını atlayıp ${hx(p - 1)} konumundaki ENCRYP alanına geç: “${enc}”, ama standardın tanımladığı tek değer 0.`), 'ENCRYP');
  if (p > b.length) return B.short(b.length);

  B.group(t('Originator', 'Kaynak'));
  const hex = (o: number) => (b[o] ?? 0).toString(16).toUpperCase().padStart(2, '0');
  B.add(p, 3, 'hdr', t('Background colour', 'Arka plan rengi'), `#${hex(p)}${hex(p + 1)}${hex(p + 2)}`, t('FBKGC: three binary bytes, red, green, blue, for areas no image covers.', 'FBKGC: hiçbir görüntünün kaplamadığı alanlar için kırmızı, yeşil, mavi olarak üç ikili byte.'));
  p += 3;
  f('ONAME', 24, 'str', t('Originator name', 'Kaynak adı'));
  f('OPHONE', 18, 'str', t('Originator phone', 'Kaynak telefonu'));

  B.group(t('Segment table', 'Bölüm tablosu'));
  const flv = f('FL', 12, 'len', t('File length', 'Dosya uzunluğu'), t('Bytes in the whole file, header included; 999999999999 when it was streamed.', 'Başlık dahil tüm dosyanın byte sayısı; akışla yazıldıysa 999999999999.'), len);
  const fl = int(flv);
  const n0 = b.length;
  step(p - 12, 12, t(`Skip the background colour, the originator name and phone to FL at ${hx(p - 12)}. `, `Arka plan rengini, kaynak adını ve telefonunu atlayıp ${hx(p - 12)} konumundaki FL alanına geç. `)
    + (fl === 999999999999 ? t('It is 999999999999: the length was not known when the file was written, so read to the end of the file.', 'Değeri 999999999999: dosya yazılırken uzunluk bilinmiyordu; dosyanın sonuna kadar oku.')
      : !fl ? t(`It is “${flv}”, not a usable length; read to the end of the file.`, `Değeri “${flv}”, kullanılabilir bir uzunluk değil; dosyanın sonuna kadar oku.`)
        : fl === n0 ? t(`It is ${fl.toLocaleString('en')}, the size of this file: nothing is missing.`, `Değeri ${fl.toLocaleString('tr')}, bu dosyanın boyutu: eksik bir şey yok.`)
          : fl > n0 ? t(`It is ${fl.toLocaleString('en')}, but the file has only ${size(t, n0)}, ${(fl - n0).toLocaleString('en')} fewer.`, `Değeri ${fl.toLocaleString('tr')}, ama dosyada yalnızca ${size(t, n0)} var, ${(fl - n0).toLocaleString('tr')} byte az.`)
            : t(`It is ${fl.toLocaleString('en')}; the file has ${size(t, n0 - fl)} more, past that end.`, `Değeri ${fl.toLocaleString('tr')}; dosyada bu sonun ötesinde ${size(t, n0 - fl)} daha var.`)), 'FL');
  const hlv = f('HL', 6, 'len', t('Header length', 'Başlık uzunluğu'), t('Bytes in this file header; the first segment starts here.', 'Bu dosya başlığının byte sayısı; ilk bölüm burada başlar.'), len);
  const hl = int(hlv);
  step(p - 6, 6, hl ? t(`HL is ${hl.toLocaleString('en')}: the file header is ${size(t, hl)} long, so the first segment should start at ${hx(hl)}.`, `HL ${hl.toLocaleString('tr')}: dosya başlığı ${size(t, hl)} uzunluğunda, yani ilk bölüm ${hx(hl)} konumunda başlamalı.`)
    : t(`HL is “${hlv}”, not a usable length.`, `HL “${hlv}”, kullanılabilir bir uzunluk değil.`), 'HL');
  /** Segment kinds in file order: count mnemonic, subheader and data length widths. */
  const kinds = [
    { k: 'image', c: 'NUMI', sh: ['LISH', 6], d: ['LI', 10], en: 'Image', tr: 'Görüntü' },
    { k: 'graphic', c: 'NUMS', sh: ['LSSH', 4], d: ['LS', 6], en: 'Graphic', tr: 'Grafik' },
    { k: 'reserved', c: 'NUMX', sh: ['', 0], d: ['', 0], en: 'Reserved', tr: 'Ayrılmış' },
    { k: 'text', c: 'NUMT', sh: ['LTSH', 4], d: ['LT', 5], en: 'Text', tr: 'Metin' },
    { k: 'des', c: 'NUMDES', sh: ['LDSH', 4], d: ['LD', 9], en: 'DES', tr: 'DES' },
    { k: 'res', c: 'NUMRES', sh: ['LRESH', 4], d: ['LRE', 7], en: 'Reserved extension', tr: 'Ayrılmış uzantı' },
  ] as const;
  const segs: { k: (typeof kinds)[number]['k']; i: number; sh: number; d: number }[] = [];
  const word = (s: (typeof kinds)[number]) => (s.k === 'des' ? ['DES', 'DES'] : [s.en.toLowerCase(), s.tr.toLocaleLowerCase('tr')]) as [string, string];
  /** Count fields read as 0 and not yet said, with where the first of them starts. */
  let zeros: (typeof kinds)[number][] = [];
  let zq = 0;
  const flush = () => {
    if (!zeros.length) return;
    const codes = zeros.map((s) => s.c);
    step(zq, zeros.length * 3, t(`${list(codes, 'and')} ${zeros.length > 1 ? 'are' : 'is'} 0: no ${list(zeros.map((s) => word(s)[0]), 'or')} segments.`, `${list(codes, 've')} 0: ${list(zeros.map((s) => word(s)[1]), 'ya da')} ${zeros.at(-1)!.k === 'reserved' ? 'bölüm' : 'bölümü'} yok.`), list(codes, t('and', 've')));
    zeros = [];
  };
  for (const s of kinds) {
    if (p >= b.length) {
      flush();
      step(p, 3, '', s.c);
      break;
    }
    const q = p;
    const cv = f(s.c, 3, 'len', t(`${s.en} segments`, `${s.tr} bölümleri`), s.k === 'reserved' ? t('Reserved for future use; always 000.', 'İleride kullanım için ayrılmış; her zaman 000.') : '', (v) => String(num(v)));
    const count = int(cv);
    if (count || !/^\d+$/.test(cv)) flush();
    if (!count && /^\d+$/.test(cv)) {
      if (!zeros.length) zq = q;
      zeros.push(s);
    } else if (!count) step(q, 3, t(`${s.c} at ${hx(q)} is “${cv}”, not a number; it counts as 0.`, `${hx(q)} konumundaki ${s.c} “${cv}”, sayı değil; 0 sayılır.`), s.c);
    if (!s.sh[1]) {
      if (count) step(q, 3, t(`${s.c} is ${count}, but this count is reserved and must be 000; no length fields follow it.`, `${s.c} ${count}, ama bu sayı ayrılmış ve 000 olmalı; ardından uzunluk alanı gelmez.`), s.c);
      continue;
    }
    for (let i = 1; i <= count; i++) {
      if (p >= b.length) {
        B.short(b.length);
        break;
      }
      const sh = int(f(s.sh[0] + i, s.sh[1], 'len', t(`${s.en} subheader length`, `${s.tr} alt başlık uzunluğu`), '', len));
      const d = int(f(s.d[0] + i, s.d[1], 'len', t(`${s.en} length`, `${s.tr} uzunluğu`), '', len));
      segs.push({ k: s.k, i, sh, d });
    }
    if (!count) continue;
    const [en, tr] = word(s);
    const mine = segs.filter((x) => x.k === s.k);
    const one = mine[0] ?? { sh: 0, d: 0 };
    const sumSh = mine.reduce((a, x) => a + x.sh, 0);
    const sumD = mine.reduce((a, x) => a + x.d, 0);
    step(q, 3 + count * (s.sh[1] + s.d[1]), count === 1
      ? t(`${s.c} is 1: one ${en} segment. ${s.sh[0]}1 gives its subheader length, ${size(t, one.sh)}, and ${s.d[0]}1 its data length, ${size(t, one.d)}.`, `${s.c} 1: bir ${tr} bölümü. ${s.sh[0]}1 alt başlık uzunluğunu (${size(t, one.sh)}), ${s.d[0]}1 veri uzunluğunu (${size(t, one.d)}) verir.`)
      : t(`${s.c} is ${count}: ${count} ${en} segments, each with a ${s.sh[1]}-digit ${s.sh[0]} and a ${s.d[1]}-digit ${s.d[0]}. Their subheaders take ${size(t, sumSh)} and their data ${size(t, sumD)}.`, `${s.c} ${count}: ${count} ${tr} bölümü; her biri ${s.sh[1]} basamaklı ${s.sh[0]} ve ${s.d[1]} basamaklı ${s.d[0]} taşır. Alt başlıkları ${size(t, sumSh)}, verileri ${size(t, sumD)} tutar.`), t(`${s.c} and its lengths`, `${s.c} ve uzunlukları`));
  }
  flush();
  const qu = p;
  let ud = -1;
  let xd = -1;
  if (p < b.length) {
    ud = ext('UDHD', t('User-defined header data', 'Kullanıcı tanımlı başlık verisi'));
    if (p < b.length) xd = ext('XHD', t('Extended header data', 'Genişletilmiş başlık verisi'));
  }
  const tre = (code: string, n: number) => n >= 3 ? t(`${code} is ${n}: ${size(t, n - 3)} of TREs after its 3-digit overflow number`, `${code} ${n}: 3 basamaklı taşma numarasından sonra ${size(t, n - 3)} TRE`)
    : n ? t(`${code} is ${n}, too short for its 3-digit overflow number, so nothing follows it`, `${code} ${n}; 3 basamaklı taşma numarası için kısa, ardından bir şey gelmez`) : t(`${code} is 0`, `${code} 0`);
  // when XHDL or UDHDL was not reached, the span runs past the file and the step says where the file ends
  step(qu, p - qu + (xd < 0 ? 5 : 0) + (ud < 0 ? 5 : 0), (ud || xd ? t(`${tre('UDHDL', ud)}; ${tre('XHDL', xd)}.`, `${tre('UDHDL', ud)}; ${tre('XHDL', xd)}.`) : t('UDHDL and XHDL are 0: the header carries no TREs.', 'UDHDL ve XHDL 0: başlıkta TRE yok.'))
    + (hl === p ? t(` The header ends at ${hx(p)}, as HL says.`, ` Başlık, HL’nin dediği gibi ${hx(p)} konumunda biter.`)
      : hl > p ? t(` The fields end at ${hx(p)}, but HL says ${hx(hl)}; this walk starts the segments at HL.`, ` Alanlar ${hx(p)} konumunda biter, ama HL ${hx(hl)} diyor; bu okuma bölümleri HL’den başlatır.`)
        : t(` HL says ${hx(hl)}, but the fields take ${size(t, p)}; this walk starts the segments at ${hx(p)}.`, ` HL ${hx(hl)} diyor, ama alanlar ${size(t, p)} tutuyor; bu okuma bölümleri ${hx(p)} konumundan başlatır.`)), t('UDHDL and XHDL', 'UDHDL ve XHDL'));
  const end = fl > 0 && fl < 999999999999 ? fl : b.length;
  if (end > b.length || p < MIN_HL || p > b.length) B.short(b.length);

  /** The closing sentence of the last segment's last step: what follows its data. */
  let tail = '';
  let o = hl >= p ? hl : p;
  const counts: Record<string, number> = {};
  for (const s of segs) counts[s.k] = s.i;
  /** Where the previous segment's data starts, and its length. */
  let prev: [number, number] | null = null;
  for (const [j, s] of segs.entries()) {
    const K = kinds.find((x) => x.k === s.k)!;
    const [en, tr] = word(K);
    const code = { image: 'IM', graphic: 'SY', text: 'TE', des: 'DE', res: 'RE', reserved: '' }[s.k];
    const stop = o + s.sh + s.d;
    tail = j < segs.length - 1 ? '' : stop === b.length ? t(' That is the end of the file.', ' Burası dosyanın sonu.') : stop < b.length ? t(` ${size(t, b.length - stop)} ${b.length - stop === 1 ? 'follows' : 'follow'} it.`, ` Ardından ${size(t, b.length - stop)} gelir.`) : '';
    quiet = false;
    if (s.i > 1) {
      const n = counts[s.k]!;
      // later segments of a kind are read the same way: one step names the run, or where the file ends inside it
      if (s.i === n || stop > b.length || o >= b.length) step(o, s.sh + s.d, n > 2
        ? t(`Read ${en} segments 2 to ${n} the same way: each starts where the previous one’s data ends. The last runs from ${hx(o)} to ${hx(stop)}.`, `2. ile ${n}. ${tr} bölümlerini aynı şekilde oku: her biri bir öncekinin verisinin bittiği yerde başlar. Sonuncusu ${hx(o)} konumundan ${hx(stop)} konumuna uzanır.`) + tail
        : t(`Read ${en} segment 2 the same way: it runs from ${hx(o)} to ${hx(stop)}.`, `2. ${tr} bölümünü aynı şekilde oku: ${hx(o)} konumundan ${hx(stop)} konumuna uzanır.`) + tail, t(`${en} segment ${s.i}`, `${s.i}. ${tr} bölümü`));
      quiet = true;
    } else {
      const got = r.str(o, 2);
      const opens = got === code ? t(`, with ${code}.`, `; ${code} ile açılır.`) : t(`, but its first 2 bytes are “${got}”, not ${code}.`, `, ama ilk 2 byte’ı ${code} değil, “${got}”.`);
      step(o, 2, (prev ? t(`The previous segment’s data ends at ${hx(prev[0])} + ${prev[1]} = ${hx(o)}; the first ${en} segment starts there`, `Önceki bölümün verisi ${hx(prev[0])} + ${prev[1]} = ${hx(o)} konumunda biter; ilk ${tr} bölümü orada başlar`)
        : t(`The first segment, ${en} segment 1, starts at ${hx(o)}`, `İlk bölüm, 1. ${tr} bölümü, ${hx(o)} konumunda başlar`)) + opens, t(`the first ${en} segment`, `ilk ${tr} bölümü`));
    }
    if (o >= b.length) break;
    const sub = Math.min(s.sh, b.length - o);
    const data = o + s.sh;
    p = o;
    if (s.k === 'image') {
      B.group(t(`Image subheader ${s.i}`, `Görüntü alt başlığı ${s.i}`));
      const im = image(data, s.d);
      if (data < b.length && s.d) {
        B.group(t(`Image data ${s.i}`, `Görüntü verisi ${s.i}`));
        B.add(data, s.d, 'dat', t('Image data', 'Görüntü verisi'), im, t('Pixels in the order the image mode gives, or the compressed stream the compression field names.', 'Görüntü kipinin verdiği sırada pikseller ya da sıkıştırma alanının adlandırdığı sıkıştırılmış akış.'));
      }
    } else if (s.k === 'graphic') {
      B.group(t(`Graphic subheader ${s.i}`, `Grafik alt başlığı ${s.i}`));
      f('SY', 2, 'sig', t('Segment type', 'Bölüm türü'));
      f('SID', 10, 'str', t('Graphic identifier', 'Grafik kimliği'));
      f('SNAME', 20, 'str', t('Graphic name', 'Grafik adı'));
      security('SS');
      f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
      f('SFMT', 1, 'hdr', t('Graphic type', 'Grafik türü'), t('C: Computer Graphics Metafile.', 'C: Computer Graphics Metafile.'));
      f('SSTRUCT', 13, 'hdr', t('Reserved', 'Ayrılmış'));
      f('SDLVL', 3, 'hdr', t('Display level', 'Görüntüleme düzeyi'));
      f('SALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'));
      f('SLOC', 10, 'hdr', t('Graphic location', 'Grafik konumu'), t('Row and column, 5 digits each, relative to the attached segment.', 'Bağlı bölüme göre satır ve sütun, her biri 5 basamak.'));
      f('SBND1', 10, 'hdr', t('First bound', 'İlk sınır'));
      f('SCOLOR', 1, 'hdr', t('Graphic colour', 'Grafik rengi'), t('C: colour, M: monochrome.', 'C: renkli, M: tek renk.'));
      f('SBND2', 10, 'hdr', t('Second bound', 'İkinci sınır'));
      f('SRES2', 2, 'hdr', t('Reserved', 'Ayrılmış'));
      ext('SXSHD', t('Extended subheader data', 'Genişletilmiş alt başlık verisi'));
      if (s.d) step(data, s.d, t(`The graphic data starts at ${hx(o)} + ${s.sh} = ${hx(data)} and LS gives ${size(t, s.d)}; this walk does not draw it. It ends at ${hx(stop)}.`, `Grafik verisi ${hx(o)} + ${s.sh} = ${hx(data)} konumunda başlar ve LS ${size(t, s.d)} verir; bu okuma onu çizmez. ${hx(stop)} konumunda biter.`) + tail, t('the graphic data', 'grafik verisi'));
      seg(data, s.d, t(`Graphic data ${s.i}`, `Grafik verisi ${s.i}`), t('Graphic data', 'Grafik verisi'), by(s.d), t('A CGM drawing.', 'Bir CGM çizimi.'));
    } else if (s.k === 'text') {
      B.group(t(`Text subheader ${s.i}`, `Metin alt başlığı ${s.i}`));
      f('TE', 2, 'sig', t('Segment type', 'Bölüm türü'));
      f('TEXTID', 7, 'str', t('Text identifier', 'Metin kimliği'));
      f('TXTALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'));
      f('TXTDT', 14, 'hdr', t('Text date and time', 'Metin tarihi ve saati'), '', date);
      f('TXTITL', 80, 'str', t('Text title', 'Metin başlığı'));
      security('TS');
      f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
      const fmts: Record<string, string> = { STA: t('standard ASCII', 'standart ASCII'), MTF: t('USMTF message', 'USMTF iletisi'), UT1: t('extended character set', 'genişletilmiş karakter kümesi'), U8S: t('UTF-8 subset', 'UTF-8 alt kümesi') };
      const fmt = f('TXTFMT', 3, 'hdr', t('Text format', 'Metin biçimi'), '', yn(fmts));
      step(p - 3, 3, t(`Skip TEXTID, the date, TXTITL and the 167-byte text security block to TXTFMT at ${hx(p - 3)}: ${fmt}${fmts[fmt] ? ` (${fmts[fmt]})` : ', not a format the standard names'}.`, `TEXTID, tarih, TXTITL ve 167 byte’lık metin güvenlik bloğunu atlayıp ${hx(p - 3)} konumundaki TXTFMT alanına geç: ${fmt}${fmts[fmt] ? ` (${fmts[fmt]})` : '; standardın adlandırdığı bir biçim değil'}.`), 'TXTFMT');
      ext('TXSHD', t('Extended subheader data', 'Genişletilmiş alt başlık verisi'));
      const line = r.str(data, Math.min(s.d, 60)).split(/[\r\n]/)[0]!.trim();
      if (s.d) step(data, s.d, t(`The text starts at ${hx(o)} + ${s.sh} = ${hx(data)} and LT gives ${size(t, s.d)}${line ? `: “${line}”` : ''}. It ends at ${hx(stop)}.`, `Metin ${hx(o)} + ${s.sh} = ${hx(data)} konumunda başlar ve LT ${size(t, s.d)} verir${line ? `: “${line}”` : ''}. ${hx(stop)} konumunda biter.`) + tail, t('the text', 'metin'));
      seg(data, s.d, t(`Text ${s.i}`, `Metin ${s.i}`), t('Text', 'Metin'), r.str(data, Math.min(s.d, 160)).trim(), t('Lines end in CR LF.', 'Satırlar CR LF ile biter.'));
    } else {
      const des = s.k === 'des';
      const x = des ? 'DES' : 'RES';
      B.group(des ? t(`DES subheader ${s.i}`, `DES alt başlığı ${s.i}`) : t(`Reserved extension subheader ${s.i}`, `Ayrılmış uzantı alt başlığı ${s.i}`));
      f(des ? 'DE' : 'RE', 2, 'sig', t('Segment type', 'Bölüm türü'));
      const id = f(x + 'ID', 25, 'str', t(`${x} identifier`, `${x} kimliği`), des ? t('Names the data extension; TRE_OVERFLOW holds TREs that did not fit a header.', 'Veri uzantısını adlandırır; TRE_OVERFLOW bir başlığa sığmayan TRE’leri tutar.') : '');
      f(x + 'VER', 2, 'hdr', t(`${x} version`, `${x} sürümü`));
      security(x);
      if (des && id === 'TRE_OVERFLOW') {
        f('DESOFLW', 6, 'hdr', t('Overflowed header type', 'Taşan başlık türü'));
        f('DESITEM', 3, 'hdr', t('Overflowed item', 'Taşan öğe'));
      }
      const n = int(f(x + 'SHL', 4, 'len', t(`${x} user subheader length`, `${x} kullanıcı alt başlığı uzunluğu`), '', len));
      if (n) {
        B.add(p, n, 'dat', t(`${x} user subheader`, `${x} kullanıcı alt başlığı`), by(n));
        p += n;
      }
      if (s.d) step(data, s.d, t(`${x}ID is “${id}”. Its data starts at ${hx(o)} + ${s.sh} = ${hx(data)} and takes ${size(t, s.d)}, up to ${hx(stop)}.`, `${x}ID “${id}”. Verisi ${hx(o)} + ${s.sh} = ${hx(data)} konumunda başlar, ${size(t, s.d)} tutar ve ${hx(stop)} konumuna kadar sürer.`) + tail, t(`the ${x} data`, `${x} verisi`));
      seg(data, s.d, des ? t(`DES data ${s.i}`, `DES verisi ${s.i}`) : t(`Reserved extension data ${s.i}`, `Ayrılmış uzantı verisi ${s.i}`), t(`${x} data`, `${x} verisi`), by(s.d));
    }
    // subheader bytes the fixed fields did not reach
    if (p < o + sub) B.add(p, o + sub - p, 'dat', t('Rest of subheader', 'Alt başlığın kalanı'), by(o + sub - p));
    prev = [data, s.d];
    o = data + s.d;
  }
  quiet = false;

  const last = Math.max(o, p);
  if (last < b.length && end <= b.length && last >= end) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(last, b.length - last, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - last), t('Bytes past the file length the header gives.', 'Başlığın verdiği dosya uzunluğundan sonraki byte’lar.'));
    B.trailing();
  }
  if (o > b.length) B.short(b.length);

  function seg(o: number, n: number, group: string, name: string, val: string, desc = '') {
    if (!n || o >= b.length) return;
    B.group(group);
    B.add(o, n, 'dat', name, val, desc);
  }

  /** The image subheader at p; returns the image data's summary. */
  function image(data: number, d: number) {
    const s0 = p;
    f('IM', 2, 'sig', t('Segment type', 'Bölüm türü'), t('IM marks an image subheader.', 'IM bir görüntü alt başlığını işaretler.'));
    f('IID1', 10, 'str', t('Image identifier 1', 'Görüntü kimliği 1'));
    f('IDATIM', 14, 'hdr', t('Image date and time', 'Görüntü tarihi ve saati'), t('When the image was acquired, CCYYMMDDhhmmss.', 'Görüntünün elde edildiği an, CCYYMMDDhhmmss.'), date);
    f('TGTID', 17, 'str', t('Target identifier', 'Hedef kimliği'));
    f('IID2', 80, 'str', t('Image identifier 2', 'Görüntü kimliği 2'), t('Free-text title of the image.', 'Görüntünün serbest metin başlığı.'));
    security('IS');
    f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
    f('ISORCE', 42, 'str', t('Image source', 'Görüntü kaynağı'), t('Sensor or source of the image.', 'Görüntünün algılayıcısı ya da kaynağı.'));
    const rc = p;
    const rv = f('NROWS', 8, 'len', t('Rows', 'Satırlar'), t('Significant rows of pixels.', 'Anlamlı piksel satırları.'), px);
    const rows = int(rv);
    const cv = f('NCOLS', 8, 'len', t('Columns', 'Sütunlar'), t('Significant columns of pixels.', 'Anlamlı piksel sütunları.'), px);
    const cols = int(cv);
    const nums = /^\d+$/.test(rv) && /^\d+$/.test(cv);
    step(rc, 16, t(`Skip the identifiers, the 167-byte image security block and ISORCE to NROWS at ${hx(rc)}: ` + (nums ? `${rows.toLocaleString('en')} rows of ${plural(cols, 'pixel')}.` : `NROWS “${rv}” and NCOLS “${cv}” are not both numbers.`), `Kimlikleri, 167 byte’lık görüntü güvenlik bloğunu ve ISORCE alanını atlayıp ${hx(rc)} konumundaki NROWS alanına geç: ` + (nums ? `${cols.toLocaleString('tr')} piksellik ${rows.toLocaleString('tr')} satır.` : `NROWS “${rv}”, NCOLS “${cv}”; en az biri sayı değil.`)), 'NROWS');
    const pv = f('PVTYPE', 3, 'hdr', t('Pixel value type', 'Piksel değer türü'), '', yn({ INT: t('unsigned integer', 'işaretsiz tamsayı'), B: t('bi-level', 'iki düzeyli'), SI: t('signed integer', 'işaretli tamsayı'), R: t('real', 'gerçel'), C: t('complex', 'karmaşık') }));
    const irep = f('IREP', 8, 'hdr', t('Image representation', 'Görüntü gösterimi'), t('How the bands make a picture: MONO, RGB, RGB/LUT, MULTI, YCbCr601, …', 'Bantların nasıl resim oluşturduğu: MONO, RGB, RGB/LUT, MULTI, YCbCr601, …'));
    const icat = f('ICAT', 8, 'hdr', t('Image category', 'Görüntü kategorisi'), t('VIS for visible light; IR, SAR, MS and others for other sensors.', 'Görünür ışık için VIS; diğer algılayıcılar için IR, SAR, MS ve diğerleri.'));
    const abv = f('ABPP', 2, 'hdr', t('Actual bits per pixel', 'Gerçek piksel başına bit'), t('Significant bits in each stored pixel value.', 'Saklanan her piksel değerindeki anlamlı bit.'), (v) => `${num(v)} bit`);
    const abpp = num(abv);
    const blank = (v: string) => v || t('blank', 'boş');
    step(rc + 16, 21, t(`PVTYPE ${blank(pv)}, IREP ${blank(irep)}, ICAT ${blank(icat)}: the pixel value type, how the bands form a picture, and the kind of sensor. `, `PVTYPE ${blank(pv)}, IREP ${blank(irep)}, ICAT ${blank(icat)}: piksel değer türü, bantların resmi nasıl oluşturduğu ve algılayıcı türü. `)
      + (/^\d+$/.test(abv) ? t(`ABPP ${abpp}: ${plural(abpp, 'bit')} of each value ${abpp === 1 ? 'is' : 'are'} significant.`, `ABPP ${abpp}: her değerin ${abpp} biti anlamlı.`) : t(`ABPP “${abv}” is not a number.`, `ABPP “${abv}” sayı değil.`)), 'PVTYPE');
    f('PJUST', 1, 'hdr', t('Pixel justification', 'Piksel hizalaması'), t('R: significant bits at the right of the stored value; L: at the left.', 'R: anlamlı bitler saklanan değerin sağında; L: solunda.'));
    const icq = p;
    const coords: Record<string, string> = { U: 'UTM MGRS', G: t('geographic', 'coğrafi'), N: t('UTM north', 'UTM kuzey'), S: t('UTM south', 'UTM güney'), D: t('decimal degrees', 'ondalık derece') };
    const ic = f('ICORDS', 1, 'hdr', t('Image coordinate system', 'Görüntü koordinat sistemi'), t('Blank when there are no corner coordinates.', 'Köşe koordinatı yoksa boş.'), yn(coords));
    const c1 = r.str(p, 15).trim();
    step(icq, ic ? 61 : 1, !ic ? t(`ICORDS at ${hx(icq)} is blank: there are no corner coordinates, so IGEOLO is left out.`, `${hx(icq)} konumundaki ICORDS boş: köşe koordinatı yok, IGEOLO alanı yer almaz.`)
      : t(`ICORDS at ${hx(icq)} is ${ic}${coords[ic] ? ` (${coords[ic]})` : ''}: the 60-byte IGEOLO after it gives the four corners, the first “${c1}”.`, `${hx(icq)} konumundaki ICORDS ${ic}${coords[ic] ? ` (${coords[ic]})` : ''}: ardından gelen 60 byte’lık IGEOLO dört köşeyi verir; ilki “${c1}”.`), 'ICORDS');
    if (ic) f('IGEOLO', 60, 'str', t('Image geolocation', 'Görüntü coğrafi konumu'), t('Four corners, 15 characters each: first row first column, first row last column, last row last column, last row first column.', 'Her biri 15 karakterlik dört köşe: ilk satır ilk sütun, ilk satır son sütun, son satır son sütun, son satır ilk sütun.'));
    const ncq = p;
    const nicom = int(f('NICOM', 1, 'len', t('Image comments', 'Görüntü yorumları'), t('Number of 80-character comments that follow.', 'Ardından gelen 80 karakterlik yorum sayısı.')));
    for (let i = 1; i <= nicom; i++) f('ICOM' + i, 80, 'str', t(`Image comment ${i}`, `Görüntü yorumu ${i}`));
    const comps: Record<string, string> = { NC: t('not compressed', 'sıkıştırmasız'), NM: t('not compressed, masked', 'sıkıştırmasız, maskeli'), C1: t('bi-level, ITU-T T.4', 'iki düzeyli, ITU-T T.4'), C3: 'JPEG', M3: t('JPEG, masked', 'JPEG, maskeli'), C4: t('vector quantization', 'vektör nicemleme'), C5: t('lossless JPEG', 'kayıpsız JPEG'), C8: 'JPEG 2000', M8: t('JPEG 2000, masked', 'JPEG 2000, maskeli'), I1: t('downsampled JPEG', 'alt örneklenmiş JPEG') };
    const comp = f('IC', 2, 'hdr', t('Compression', 'Sıkıştırma'), t('NC: none. An M prefix means an image data mask table (block mask, pad pixel mask or both) precedes the data.', 'NC: yok. M öneki verinin önünde bir görüntü verisi maske tablosu (blok maskesi, dolgu pikseli maskesi ya da ikisi) olduğunu belirtir.'), yn(comps));
    const rate = comp !== 'NC' && comp !== 'NM' ? f('COMRAT', 4, 'hdr', t('Compression rate', 'Sıkıştırma oranı')) : '';
    const icName = comps[comp] ? ` (${comps[comp]})` : '';
    step(ncq, p - ncq, (nicom ? t(`NICOM ${nicom}: skip ${plural(nicom, 'comment')} of 80 bytes. `, `NICOM ${nicom}: 80 byte’lık ${nicom} yorumu atla. `) : t('NICOM 0: no comments. ', 'NICOM 0: yorum yok. '))
      + (comp === 'NC' ? t(`IC NC${icName}: the blocks are stored as plain pixel values.`, `IC NC${icName}: bloklar düz piksel değerleri olarak saklanır.`)
        : comp === 'NM' ? t(`IC NM${icName}: plain pixel values, after an image data mask table (a block mask, a pad pixel mask or both).`, `IC NM${icName}: bir görüntü verisi maske tablosundan (blok maskesi, dolgu pikseli maskesi ya da ikisi) sonra düz piksel değerleri.`)
          : comps[comp] ? t(`IC ${comp}${icName}, COMRAT ${rate}: the data is a compressed stream, which this walk does not decode.`, `IC ${comp}${icName}, COMRAT ${rate}: veri sıkıştırılmış bir akış; bu okuma onu çözmez.`)
            : t(`IC “${comp}” is not a compression code this page knows; COMRAT is “${rate}”.`, `IC “${comp}” bu sayfanın bildiği bir sıkıştırma kodu değil; COMRAT “${rate}”.`)), 'IC');
    const nbq = p;
    const nb = f('NBANDS', 1, 'len', t('Bands', 'Bantlar'), t('Bands in the image; 0 means the count is in XBANDS.', 'Görüntüdeki bant sayısı; 0 ise sayı XBANDS’tedir.'));
    let bands = int(nb);
    if (!bands) bands = int(f('XBANDS', 5, 'len', t('Extended band count', 'Genişletilmiş bant sayısı')));
    const reps: string[] = [];
    let lutBands = 0;
    for (let i = 1; i <= bands && p < b.length; i++) {
      const rep = f('IREPBAND' + i, 2, 'hdr', t('Band representation', 'Bant gösterimi'), t('This band’s role: M, R, G, B, LU, Y, Cb, Cr or blank.', 'Bu bandın rolü: M, R, G, B, LU, Y, Cb, Cr ya da boş.'));
      f('ISUBCAT' + i, 6, 'hdr', t('Band subcategory', 'Bant alt kategorisi'), t('Often the wavelength for multispectral bands.', 'Çok bantlı görüntülerde çoğunlukla dalga boyu.'));
      f('IFC' + i, 1, 'hdr', t('Filter condition', 'Filtre durumu'), t('Always N.', 'Her zaman N.'));
      f('IMFLT' + i, 3, 'hdr', t('Standard filter code', 'Standart filtre kodu'));
      if (reps.length < 6) reps.push(rep || t('blank', 'boş'));
      const luts = int(f('NLUTS' + i, 1, 'len', t('Lookup tables', 'Arama tabloları'), t('0 to 4 lookup tables for this band.', 'Bu bant için 0 ile 4 arası arama tablosu.')));
      if (luts) {
        lutBands++;
        const ne = int(f('NELUT' + i, 5, 'len', t('Lookup table entries', 'Arama tablosu girdileri')));
        B.add(p, ne * luts, 'dat', t('Lookup tables', 'Arama tabloları'), t(`${luts} × ${ne} entries`, `${luts} × ${ne} girdi`));
        p += ne * luts;
      }
    }
    const shown = bands > reps.length ? reps.join(', ') + ', …' : list(reps, t('and', 've'));
    step(nbq, p - nbq, t(`NBANDS ${nb}${nb === '0' ? `, so XBANDS gives the count, ${bands}` : ''}: `, `NBANDS ${nb}${nb === '0' ? `; sayıyı XBANDS veriyor (${bands})` : ''}: `)
      + (!bands ? t('no bands.', 'bant yok.') : bands === 1 ? t(`band 1 is ${shown}`, `1. bant ${shown}`) : t(`the bands are ${shown}`, `bantlar ${shown}`))
      + (!bands ? '' : lutBands ? t(`; ${plural(lutBands, 'band')} ${lutBands === 1 ? 'carries' : 'carry'} lookup tables.`, `; ${lutBands} bant arama tablosu taşır.`) : '.'), 'NBANDS');
    f('ISYNC', 1, 'hdr', t('Image sync code', 'Görüntü eşzamanlama kodu'), t('Always 0.', 'Her zaman 0.'));
    const imq = p;
    const modes: Record<string, string> = { B: t('band interleaved by block', 'bloğa göre bant iç içe'), P: t('pixel interleaved', 'piksele göre iç içe'), R: t('band interleaved by row', 'satıra göre bant iç içe'), S: t('band sequential', 'bant sıralı') };
    const mode = f('IMODE', 1, 'hdr', t('Image mode', 'Görüntü kipi'), t('How the bands are interleaved in the data.', 'Bantların veride nasıl iç içe geçtiği.'), yn(modes));
    const nbpr = num(f('NBPR', 4, 'len', t('Blocks per row', 'Satır başına blok'), '', (v) => String(num(v))));
    const nbpc = num(f('NBPC', 4, 'len', t('Blocks per column', 'Sütun başına blok'), '', (v) => String(num(v))));
    const bw = num(f('NPPBH', 4, 'len', t('Pixels per block, horizontal', 'Blok başına yatay piksel'), t('0000 means the block is as wide as the image (only with one block per row).', '0000 bloğun görüntü kadar geniş olduğunu belirtir (satır başına tek blok varsa).'), px)) || cols;
    const bh = num(f('NPPBV', 4, 'len', t('Pixels per block, vertical', 'Blok başına dikey piksel'), '', px)) || rows;
    const nbpp = int(f('NBPP', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), t('Bits each pixel value takes in each band, before compression.', 'Her piksel değerinin her bantta sıkıştırmadan önce kapladığı bit.'), (v) => `${num(v)} bit`));
    step(imq, 19, t(`IMODE ${mode}${modes[mode] ? ` (${modes[mode]})` : ''}: ${nbpr} × ${nbpc} blocks of ${bw} × ${bh} pixels; NBPP ${nbpp} bit${nbpp === 1 ? '' : 's'} per value.`, `IMODE ${mode}${modes[mode] ? ` (${modes[mode]})` : ''}: ${bw} × ${bh} piksellik ${nbpr} × ${nbpc} blok; NBPP değer başına ${nbpp} bit.`), 'IMODE');
    f('IDLVL', 3, 'hdr', t('Display level', 'Görüntüleme düzeyi'), t('Drawing order among segments; lower levels are drawn first.', 'Bölümler arası çizim sırası; düşük düzeyler önce çizilir.'));
    f('IALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'), t('Display level of the segment this one is attached to; 000 for none.', 'Bu bölümün bağlı olduğu bölümün görüntüleme düzeyi; yoksa 000.'));
    f('ILOC', 10, 'hdr', t('Image location', 'Görüntü konumu'), t('Row and column of the first pixel, 5 digits each, relative to the attached segment.', 'İlk pikselin bağlı bölüme göre satır ve sütunu, her biri 5 basamak.'));
    f('IMAG', 4, 'hdr', t('Image magnification', 'Görüntü büyütmesi'));
    if (p < data) ext('UDID', t('User-defined image data', 'Kullanıcı tanımlı görüntü verisi'));
    if (p < data) ext('IXSHD', t('Image extended subheader data', 'Görüntü genişletilmiş alt başlık verisi'));
    const sh = data - s0;
    const starts = t(`The image data starts at ${hx(s0)} + ${sh} = ${hx(data)}, right after the subheader.`, `Görüntü verisi alt başlığın hemen ardından, ${hx(s0)} + ${sh} = ${hx(data)} konumunda başlar.`);
    // the first stored value is the top-left pixel only for plain 8-bit values with no mask table in front
    const k = mode === 'P' ? bands : 1;
    const first = comp === 'NC' && nbpp === 8 && rows && cols && bands && k <= 4 && d >= k;
    if (first) {
      const vals = Array.from({ length: k }, (_, i) => hex(data + i)).join(' ');
      step(data, k, starts + ' ' + (k > 1 ? t(`Its first ${k} bytes are the top-left pixel’s bands ${list(reps.slice(0, k), 'and')}: ${vals}.`, `İlk ${k} byte, sol üst pikselin ${list(reps.slice(0, k), 've')} bantları: ${vals}.`)
        : t(`Its first byte is ${bands > 1 ? `band 1 (${reps[0]}) of ` : ''}the top-left pixel: ${vals}.`, `İlk byte, sol üst pikselin ${bands > 1 ? `1. bandı (${reps[0]})` : 'değeri'}: ${vals}.`)), t('the first pixel', 'ilk piksel'));
    }
    const need = nbpr * nbpc * bw * bh * bands * (nbpp / 8);
    if (d) step(data, d, (first ? '' : starts + ' ') + (comp === 'NC' && nbpp && nbpp % 8 === 0
      ? t(`Uncompressed, ${nbpr} × ${nbpc} blocks of ${bw} × ${bh} pixels × ${plural(bands, 'band')} × ${size(t, nbpp / 8)} make ${size(t, need)}${need === d ? ', which is LI' : `, but LI gives ${size(t, d)}`}.`, `Sıkıştırmasız ${nbpr} × ${nbpc} blok × ${bw} × ${bh} piksel × ${bands} bant × ${size(t, nbpp / 8)} = ${size(t, need)}${need === d ? '; LI de bunu verir' : `, ama LI ${size(t, d)} veriyor`}.`)
      : comp === 'NC' ? t(`LI gives ${size(t, d)}; NBPP ${nbpp} is not a whole number of bytes, so this walk does not check that size.`, `LI ${size(t, d)} veriyor; NBPP ${nbpp} tam sayıda byte değil, bu okuma o boyutu denetlemez.`)
        : comp === 'NM' ? t(`LI gives ${size(t, d)}: the image data mask table, then the blocks.`, `LI ${size(t, d)} veriyor: önce görüntü verisi maske tablosu, sonra bloklar.`)
          : t(`LI gives ${size(t, d)} of ${comp} data, which this walk does not decode.`, `LI ${size(t, d)} ${comp} verisi veriyor; bu okuma onu çözmez.`))
      + t(` The data ends at ${hx(data)} + ${d} = ${hx(data + d)}.`, ` Veri ${hx(data)} + ${d} = ${hx(data + d)} konumunda biter.`) + tail, t('the image data', 'görüntü verisi'));
    else step(Math.max(s0, data - 1), 1, t(`LI is 0: the segment ends with its subheader at ${hx(s0)} + ${sh} = ${hx(data)}, with no image data.`, `LI 0: bölüm ${hx(s0)} + ${sh} = ${hx(data)} konumunda, alt başlığıyla biter; görüntü verisi yok.`) + tail, t('the last byte of the image subheader', 'görüntü alt başlığının son byte’ı'));
    const what = t(`${cols} × ${rows} px × ${bands} band × ${nbpp} bit`, `${cols} × ${rows} px × ${bands} bant × ${nbpp} bit`);
    return comp === 'NC' || comp === 'NM' ? what : `${comp} · ${what}`;
  }
}
