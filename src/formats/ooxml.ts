import { at, by, hx, inflate, reader } from '../core/bytes';
import { listing } from '../core/listing';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';
import { zip } from './zip';

// Office Open XML (docx, xlsx, pptx) and Android packages are ZIP archives with fixed part names.
// The ZIP parser maps them; these wrappers name each part and, for APK, map the signing block.

const names = (b: Uint8Array) => (at(b, 0, 'PK\x03\x04') ? (listing('ZIP', b) ?? []).map((e) => e.path) : []);
const ooxml = (b: Uint8Array, dir: string) => {
  const n = names(b);
  return n.includes('[Content_Types].xml') && n.some((x) => x.startsWith(dir));
};
export const docxMatch = (b: Uint8Array) => ooxml(b, 'word/');
export const xlsxMatch = (b: Uint8Array) => ooxml(b, 'xl/');
export const pptxMatch = (b: Uint8Array) => ooxml(b, 'ppt/');
/** Whether the entry whose local header is at `o` starts with 03 00 08 00, the header of Android binary XML; the manifest of a library (.aar) is plain text. */
const binaryXml = (b: Uint8Array, o: number) => {
  if (o + 30 > b.length || !at(b, o, 'PK\x03\x04')) return false;
  const p = o + 30 + (b[o + 26]! | (b[o + 27]! << 8)) + (b[o + 28]! | (b[o + 29]! << 8));
  const method = b[o + 8]! | (b[o + 9]! << 8);
  // 1 KB of DEFLATE data holds the code tables and the first bytes
  const x = method === 8 ? inflate(b, p, Math.min(b.length, p + 1024), 'deflate', 4096)?.out : method ? undefined : b.subarray(p, p + 4);
  return !!x && at(x, 0, '\x03\x00\x08\x00');
};
/** An app has classes.dex or resources.arsc; a split package may hold only native libraries or nothing but its manifest. */
export const apkMatch = (b: Uint8Array) => {
  if (!at(b, 0, 'PK\x03\x04')) return false;
  const list = listing('ZIP', b) ?? [];
  const manifest = list.find((e) => e.path === 'AndroidManifest.xml');
  return !!manifest && (list.some((e) => e.path === 'classes.dex' || e.path === 'resources.arsc' || /^lib\/[^/]+\/[^/]+\.so$/.test(e.path)) || binaryXml(b, manifest.o));
};

type Parts = [RegExp, string][];
const common = (t: T): Parts => [
  [/^\[Content_Types\]\.xml$/, t('Content types: the MIME type of every part, by extension or by part name.', 'İçerik türleri: her parçanın MIME türü, uzantıya ya da parça adına göre.')],
  [/^_rels\/\.rels$/, t('Package relationships: which part is the main document, and where the properties are.', 'Paket ilişkileri: hangi parçanın ana belge olduğu ve özelliklerin nerede durduğu.')],
  [/_rels\/[^/]+\.rels$/, t('Relationships of a part: the IDs it uses (rId1...) mapped to other parts, images or links.', 'Bir parçanın ilişkileri: kullandığı kimlikler (rId1...) ve karşılık gelen diğer parçalar, görseller ya da bağlantılar.')],
  [/^docProps\/core\.xml$/, t('Core properties (Dublin Core): title, author, created and modified dates.', 'Temel özellikler (Dublin Core): başlık, yazar, oluşturma ve değişiklik tarihleri.')],
  [/^docProps\/app\.xml$/, t('Application properties: the program that saved it, page, word or slide counts.', 'Uygulama özellikleri: dosyayı kaydeden program, sayfa, sözcük ya da slayt sayıları.')],
  [/^docProps\/thumbnail\./, t('Preview image shown by file browsers.', 'Dosya tarayıcılarının gösterdiği önizleme görseli.')],
  [/\/theme\/theme\d*\.xml$/, t('Theme: colour scheme, fonts and effects.', 'Tema: renk şeması, yazı tipleri ve efektler.')],
  [/\/media\//, t('Embedded media such as an image, stored as its own file.', 'Kendi dosyası olarak saklanan, görsel gibi gömülü medya.')],
];
const PARTS = {
  docx: (t: T): Parts => [
    [/^word\/document\.xml$/, t('Main document: paragraphs (w:p), runs (w:r) and text (w:t) in WordprocessingML.', 'Ana belge: WordprocessingML içinde paragraflar (w:p), metin parçaları (w:r) ve metin (w:t).')],
    [/^word\/styles\.xml$/, t('Paragraph, character and table styles.', 'Paragraf, karakter ve tablo stilleri.')],
    [/^word\/settings\.xml$/, t('Document settings: zoom, tab stops, compatibility options.', 'Belge ayarları: yakınlaştırma, sekme durakları, uyumluluk seçenekleri.')],
    [/^word\/numbering\.xml$/, t('List numbering definitions.', 'Liste numaralandırma tanımları.')],
    [/^word\/fontTable\.xml$/, t('Fonts the document uses.', 'Belgenin kullandığı yazı tipleri.')],
    [/^word\/(header|footer)\d*\.xml$/, t('Page header or footer.', 'Sayfa üst ya da alt bilgisi.')],
    [/^word\/comments\.xml$/, t('Review comments.', 'İnceleme yorumları.')],
    ...common(t),
  ],
  xlsx: (t: T): Parts => [
    [/^xl\/workbook\.xml$/, t('Workbook: the list of sheets and defined names.', 'Çalışma kitabı: sayfa listesi ve tanımlı adlar.')],
    [/^xl\/worksheets\/sheet\d+\.xml$/, t('One worksheet: rows and cells; text cells point into the shared strings.', 'Bir çalışma sayfası: satırlar ve hücreler; metin hücreleri paylaşılan dizelere işaret eder.')],
    [/^xl\/sharedStrings\.xml$/, t('Shared strings: every distinct text value, stored once and referenced by index.', 'Paylaşılan dizeler: her farklı metin değeri bir kez saklanır ve dizinle başvurulur.')],
    [/^xl\/styles\.xml$/, t('Number formats, fonts, fills, borders and cell styles.', 'Sayı biçimleri, yazı tipleri, dolgular, kenarlıklar ve hücre stilleri.')],
    [/^xl\/calcChain\.xml$/, t('Calculation chain: the order formulas were last computed in.', 'Hesaplama zinciri: formüllerin son hesaplandığı sıra.')],
    ...common(t),
  ],
  pptx: (t: T): Parts => [
    [/^ppt\/presentation\.xml$/, t('Presentation: slide list, slide size and masters.', 'Sunum: slayt listesi, slayt boyutu ve asıllar.')],
    [/^ppt\/slides\/slide\d+\.xml$/, t('One slide: its shape tree with text boxes, pictures and placeholders.', 'Bir slayt: metin kutuları, resimler ve yer tutucularla şekil ağacı.')],
    [/^ppt\/slideLayouts\//, t('Slide layout: placeholder positions a slide inherits.', 'Slayt düzeni: bir slaytın devraldığı yer tutucu konumları.')],
    [/^ppt\/slideMasters\//, t('Slide master: the background, text styles and layouts of a theme.', 'Slayt asıl: bir temanın arka planı, metin stilleri ve düzenleri.')],
    [/^ppt\/notesSlides\//, t('Speaker notes of a slide.', 'Bir slaydın konuşmacı notları.')],
    [/\/printerSettings\//, t('Printer settings saved by Office, a binary DEVMODE structure.', 'Office’in kaydettiği yazıcı ayarları; ikili bir DEVMODE yapısı.')],
    [/^ppt\/(presProps|viewProps|tableStyles)\.xml$/, t('Presentation, view or table style settings.', 'Sunum, görünüm ya da tablo stili ayarları.')],
    ...common(t),
  ],
  apk: (t: T): Parts => [
    [/^AndroidManifest\.xml$/, t('The manifest in Android binary XML: package name, version, SDK levels, permissions and components.', 'Android ikili XML biçiminde manifest: paket adı, sürüm, SDK seviyeleri, izinler ve bileşenler.')],
    [/^classes\d*\.dex$/, t('Dalvik executable: the app’s compiled classes for the Android runtime.', 'Dalvik çalıştırılabiliri: uygulamanın Android çalışma zamanı için derlenmiş sınıfları.')],
    [/^resources\.arsc$/, t('Compiled resource table: strings, dimensions and resource IDs per configuration.', 'Derlenmiş kaynak tablosu: yapılandırma başına dizeler, boyutlar ve kaynak kimlikleri.')],
    [/^res\//, t('Compiled resource: layout, drawable or other file referenced from resources.arsc.', 'Derlenmiş kaynak: resources.arsc’den başvurulan düzen, çizim ya da başka bir dosya.')],
    [/^lib\/[^/]+\/.*\.so$/, t('Native library for one CPU ABI (arm64-v8a, armeabi-v7a, x86_64...).', 'Tek bir CPU ABI’si (arm64-v8a, armeabi-v7a, x86_64...) için yerel kütüphane.')],
    [/^assets\//, t('Raw asset bundled as is.', 'Olduğu gibi paketlenmiş ham varlık.')],
    [/^META-INF\/MANIFEST\.MF$/, t('JAR manifest: a digest of every entry (v1 signature scheme).', 'JAR manifestosu: her kaydın özeti (v1 imza şeması).')],
    [/^META-INF\/[^/]+\.SF$/, t('Signature file: digests of the manifest sections (v1).', 'İmza dosyası: manifesto bölümlerinin özetleri (v1).')],
    [/^META-INF\/[^/]+\.(RSA|DSA|EC)$/, t('PKCS #7 signature block with the signing certificate (v1).', 'İmzalayan sertifikayla PKCS #7 imza bloğu (v1).')],
  ],
};

/** Runs the ZIP parser and gives each part name a description. */
function withParts(b: Uint8Array, B: Builder, parts: Parts) {
  const name = B.t('File name', 'Dosya adı');
  const W: Builder = { ...B, add: (o, n, k, nm, val, desc) => B.add(o, n, k, nm, val, nm === name ? (parts.find(([re]) => re.test(String(val)))?.[1] ?? desc) : desc) };
  zip(b, W);
}

export const docx = (b: Uint8Array, B: Builder) => withParts(b, B, PARTS.docx(B.t));
export const xlsx = (b: Uint8Array, B: Builder) => withParts(b, B, PARTS.xlsx(B.t));
export const pptx = (b: Uint8Array, B: Builder) => withParts(b, B, PARTS.pptx(B.t));

const SCHEMES: Record<number, string> = {
  0x7109871a: 'APK Signature Scheme v2', 0xf05368c0: 'APK Signature Scheme v3', 0x1b93ad61: 'APK Signature Scheme v3.1',
  0x42726577: 'Verity padding', 0x6dff800d: 'Source stamp', 0x2146444e: 'Google Play metadata', 0x504b4453: 'Dependency info',
};

/** The ZIP entries, then the APK Signing Block that sits right before the central directory. */
export function apk(b: Uint8Array, B: Builder) {
  const { t } = B;
  withParts(b, B, PARTS.apk(t));
  const r = reader(b, true);
  let e = -1;
  for (let p = b.length - 22; p >= Math.max(0, b.length - 22 - 0xffff); p--)
    if (r.u32(p) === 0x06054b50) {
      e = p;
      break;
    }
  if (e < 0) return;
  const cd = r.u32(e + 16);
  if (cd < 32 || cd > b.length || !at(b, cd - 16, 'APK Sig Block 42')) return;
  const size = Number(r.big(cd - 24));
  const start = cd - size - 8;
  if (size < 24 || start < 0) return;
  B.group(t('APK Signing Block', 'APK İmza Bloğu'));
  // zeros between the last entry's data and the block, so the block ends on a 4096-byte boundary
  let last = 0;
  for (let q = cd, k = 0; q + 46 <= b.length && r.u32(q) === 0x02014b50 && k < 65535; k++) {
    const off = r.u32(q + 42);
    if (off + 30 <= b.length && r.u32(off) === 0x04034b50) last = Math.max(last, off + 30 + r.u16(off + 26) + r.u16(off + 28) + r.u32(q + 20) + (r.u16(q + 8) & 8 ? 16 : 0));
    q += 46 + r.u16(q + 28) + r.u16(q + 30) + r.u16(q + 32);
  }
  if (last && last < start && b.subarray(last, start).every((x) => !x)) B.add(last, start - last, 'dat', t('Alignment padding', 'Hizalama dolgusu'), by(start - last), t('Zeros apksigner adds so the signing block ends on a 4096-byte boundary.', 'apksigner’ın, imza bloğu 4096 byte sınırında bitsin diye eklediği sıfırlar.'));
  B.add(start, 8, 'len', t('Block size', 'Blok boyutu'), by(size), t('Size of the block after this field; repeated before the magic.', 'Bu alandan sonraki bloğun boyutu; sihirli değerden önce tekrarlanır.'));
  let p = start + 8;
  for (let i = 0; p + 12 <= cd - 24 && i < 64; i++) {
    const len = Number(r.big(p));
    if (len < 4 || p + 8 + len > cd - 24) break;
    const id = r.u32(p + 8);
    B.add(p, 8, 'len', t('Pair length', 'Çift uzunluğu'), by(len));
    B.add(p + 8, 4, 'sig', t('Pair ID', 'Çift kimliği'), `${hx(id)} · ${SCHEMES[id] ?? '?'}`);
    B.add(p + 12, len - 4, 'dat', SCHEMES[id] ?? t('Pair value', 'Çift değeri'), by(len - 4), id === 0x42726577 ? t('Zeros that align the block to 4096 bytes.', 'Bloğu 4096 byte’a hizalayan sıfırlar.') : t('Signers: signed data (digests, certificates, attributes), signatures and public key; covers everything but this block.', 'İmzalayanlar: imzalı veri (özetler, sertifikalar, öznitelikler), imzalar ve açık anahtar; bu blok dışındaki her şeyi kapsar.'));
    p += 8 + len;
  }
  B.add(cd - 24, 8, 'len', t('Block size (again)', 'Blok boyutu (tekrar)'), by(size));
  B.add(cd - 16, 16, 'sig', t('Magic', 'Sihirli değer'), 'APK Sig Block 42');
}
