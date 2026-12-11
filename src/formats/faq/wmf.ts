import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a WMF file from its bytes?', 'Bir WMF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Most .wmf files start with D7 CD C6 9A, the Aldus placeable header key (0x9AC6CDD7 read little-endian). The META_HEADER follows at offset 22, or at offset 0 when there is no placeable header: type 01 00 or 02 00, header size 09 00 (9 words) and version 00 01 or 00 03.',
      'Çoğu .wmf dosyası Aldus yerleştirilebilir başlık anahtarı olan D7 CD C6 9A ile başlar (little-endian okununca 0x9AC6CDD7). META_HEADER 22 ofsetinde, yerleştirilebilir başlık yoksa 0 ofsetinde gelir: tür 01 00 ya da 02 00, başlık boyutu 09 00 (9 sözcük) ve sürüm 00 01 ya da 00 03.',
    ),
  },
  {
    q: t('What is the placeable header in a WMF file?', 'WMF dosyasındaki yerleştirilebilir başlık nedir?'),
    a: t(
      'A 22-byte header added by Aldus so a metafile can be placed at a known size: the key, a zero handle, a bounding box (left, top, right, bottom), the logical units per inch, 4 reserved bytes and a checksum. MS-WMF documents it as META_PLACEABLE, outside the record stream; a picture 1000 units wide at 1440 units per inch prints about 0.69 inch wide.',
      'Aldus’un bir metafile’ın bilinen bir boyutta yerleştirilebilmesi için eklediği 22 byte’lık başlık: anahtar, sıfır tanıtıcı, sınır kutusu (sol, üst, sağ, alt), inç başına mantıksal birim, 4 ayrılmış byte ve bir sağlama. MS-WMF bunu kayıt akışının dışında, META_PLACEABLE adıyla tanımlar; inç başına 1440 birimde 1000 birim genişliğindeki bir resim yaklaşık 0,69 inç genişliğinde basılır.',
    ),
  },
  {
    q: t('How is the WMF placeable header checksum computed?', 'WMF yerleştirilebilir başlık sağlaması nasıl hesaplanır?'),
    a: t(
      'XOR the ten little-endian 16-bit words before it, bytes 0 to 19: the key halves CDD7 and 9AC6, the handle, the four bounding box values, the units per inch and the two reserved words. In this sample the result is 0x52B1, stored as B1 52 at offset 20.',
      'Önündeki on adet little-endian 16 bitlik sözcüğü, yani 0-19 byte’larını XOR’layın: anahtarın CDD7 ve 9AC6 yarıları, tanıtıcı, dört sınır kutusu değeri, inç başına birim ve iki ayrılmış sözcük. Bu örnekte sonuç 0x52B1’dir ve 20 ofsetinde B1 52 olarak saklanır.',
    ),
  },
  {
    q: t('What does a WMF record look like?', 'Bir WMF kaydı neye benzer?'),
    a: t(
      'Every record starts with a 32-bit size in 16-bit words (header included, at least 3) and a 16-bit function number such as 0x041B for META_RECTANGLE, then its parameters. Coordinates are 16-bit signed values stored in reverse order: META_RECTANGLE holds bottom, right, top, left. The list ends with META_EOF, the 6 bytes 03 00 00 00 00 00.',
      'Her kayıt 16 bitlik sözcük olarak 32 bitlik bir boyutla (başlık dahil, en az 3) ve META_RECTANGLE için 0x041B gibi 16 bitlik bir işlev numarasıyla başlar, ardından parametreleri gelir. Koordinatlar ters sırada saklanan 16 bitlik işaretli değerlerdir: META_RECTANGLE alt, sağ, üst, sol tutar. Liste META_EOF ile, yani 03 00 00 00 00 00 byte’larıyla biter.',
    ),
  },
  {
    q: t('What is the difference between WMF and EMF?', 'WMF ile EMF arasındaki fark nedir?'),
    a: t(
      'WMF is the 16-bit Windows 3.x metafile: 16-bit coordinates, sizes counted in words and no fixed picture frame without the placeable header. EMF (Enhanced Metafile) is its 32-bit successor: it starts with an EMR_HEADER record (type 1) holding a bounds rectangle and the " EMF" signature at offset 40, and every record size is in bytes.',
      'WMF 16 bitlik Windows 3.x metafile’ıdır: 16 bitlik koordinatlar, sözcük olarak sayılan boyutlar ve yerleştirilebilir başlık olmadan sabit bir resim çerçevesi yok. EMF (Enhanced Metafile) onun 32 bitlik ardılıdır: sınır dikdörtgeni ve 40 ofsetinde " EMF" imzası taşıyan bir EMR_HEADER kaydıyla (tür 1) başlar ve her kayıt boyutu byte cinsindendir.',
    ),
  },
  {
    q: t('Can a WMF file contain bitmaps?', 'Bir WMF dosyası bit eşlem içerebilir mi?'),
    a: t(
      'Yes. Version 0x0300 metafiles can carry device-independent bitmaps inside records such as META_STRETCHDIB, META_DIBBITBLT and META_DIBCREATEPATTERNBRUSH: a BITMAPINFOHEADER, an optional colour table and bottom-up pixel rows padded to 4 bytes, the same layout as a BMP without its 14-byte file header.',
      'Evet. 0x0300 sürümlü metafile’lar META_STRETCHDIB, META_DIBBITBLT ve META_DIBCREATEPATTERNBRUSH gibi kayıtların içinde aygıttan bağımsız bit eşlemler taşıyabilir: bir BITMAPINFOHEADER, isteğe bağlı bir renk tablosu ve 4 byte’a dolgulanmış aşağıdan yukarı piksel satırları; 14 byte’lık dosya başlığı olmayan bir BMP ile aynı düzen.',
    ),
  },
];
