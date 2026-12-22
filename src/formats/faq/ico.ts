import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ICO or CUR file?', 'Bir ICO ya da CUR dosyası nasıl tanınır?'),
    a: t(
      'An icon starts with 00 00 01 00 at offset 0: a reserved word of 0 and a type of 1. A cursor (CUR) uses the same layout with type 2, so it starts with 00 00 02 00.',
      'Bir simge 0. ofsette 00 00 01 00 ile başlar: 0 değerli ayrılmış word ve 1 değerli tür. İmleç (CUR) aynı düzeni tür 2 ile kullanır, yani 00 00 02 00 ile başlar.',
    ),
  },
  {
    q: t('What is the structure of an ICO file?', 'ICO dosyasının yapısı nasıldır?'),
    a: t(
      'A 6-byte ICONDIR (reserved, type, image count) is followed by one 16-byte ICONDIRENTRY per image, giving width, height, colour count, planes, bits per pixel, data size and data offset. Each entry points to an image stored elsewhere in the file.',
      '6 byte\'lık ICONDIR\'i (ayrılmış alan, tür, görüntü sayısı) her görüntü için bir tane olmak üzere 16 byte\'lık ICONDIRENTRY kayıtları izler; bunlar genişlik, yükseklik, renk sayısı, düzlem, piksel başına bit, veri boyutu ve veri ofsetini verir. Her kayıt dosyanın başka bir yerinde duran bir görüntüyü gösterir.',
    ),
  },
  {
    q: t('What image formats can be inside an ICO?', 'Bir ICO içinde hangi görüntü biçimleri bulunabilir?'),
    a: t(
      'Each image is either a BMP without its 14-byte file header (a DIB header, colour table, XOR colour bitmap and 1-bit AND mask) or a complete PNG file, which Windows Vista and later accept. In the BMP case the DIB height is twice the icon height because it covers both the XOR and AND bitmaps.',
      'Her görüntü ya 14 byte\'lık dosya başlığı olmayan bir BMP\'dir (DIB başlığı, renk tablosu, XOR renk bitmap\'i ve 1 bitlik AND maskesi) ya da Windows Vista ve sonrasının kabul ettiği eksiksiz bir PNG dosyasıdır. BMP durumunda DIB yüksekliği simge yüksekliğinin iki katıdır, çünkü hem XOR hem AND bitmap\'ini kapsar.',
    ),
  },
  {
    q: t('What byte order and size limits does ICO have?', 'ICO hangi byte sırasını ve boyut sınırlarını kullanır?'),
    a: t(
      'All ICO fields are little-endian. Width and height are single bytes where 0 means 256, so a directory entry describes at most 256 x 256 pixels, and the image count is a 16-bit field.',
      'ICO\'daki tüm alanlar little-endian\'dır. Genişlik ve yükseklik tek byte\'tır ve 0 değeri 256 anlamına gelir; bu yüzden bir dizin kaydı en fazla 256 x 256 pikseli tanımlar. Görüntü sayısı 16 bitlik bir alandır.',
    ),
  },
  {
    q: t('How does a CUR file differ from an ICO file?', 'CUR dosyasının ICO dosyasından farkı nedir?'),
    a: t(
      'They share the same layout, but CUR has type 2 in ICONDIR and reuses the planes and bits-per-pixel fields of each ICONDIRENTRY as the hotspot X and Y coordinates, the pixel the pointer clicks with.',
      'İkisi aynı düzeni paylaşır; ancak CUR\'da ICONDIR türü 2\'dir ve her ICONDIRENTRY\'deki düzlem ile piksel başına bit alanları, imlecin tıkladığı piksel olan etkin noktanın X ve Y koordinatları olarak kullanılır.',
    ),
  },
  {
    q: t('Does ICO have a checksum?', 'ICO dosyasında sağlama (checksum) var mı?'),
    a: t(
      'The ICO container itself has no checksum. PNG images embedded in it keep their own CRC-32 on every chunk, while BMP images have none.',
      'ICO kapsayıcısının kendisinde sağlama yoktur. İçine gömülü PNG görüntüleri her chunk\'ta kendi CRC-32 değerini korur, BMP görüntülerinde ise sağlama bulunmaz.',
    ),
  },
  {
    q: t('What usually breaks in an ICO file?', 'Bir ICO dosyasında genellikle ne bozulur?'),
    a: t(
      'Common faults are a data offset or size that points past the end of the file, directory entries whose width or height disagree with the embedded image, and BMP images whose DIB height was not doubled for the AND mask.',
      'Sık görülen hatalar, dosyanın sonunu aşan bir veri ofseti ya da boyutu, genişliği veya yüksekliği gömülü görüntüyle uyuşmayan dizin kayıtları ve AND maskesi için DIB yüksekliği iki katına çıkarılmamış BMP görüntüleridir.',
    ),
  },
  {
    q: t('What type of file is .ico?', '.ico ne tür bir dosyadır?'),
    a: t(
      'An .ico file is a Windows icon: a small container that holds one or more versions of the same picture at different sizes and colour depths. Windows picks the entry that best fits where the icon is shown, for example 16 x 16 in a title bar or 256 x 256 for a large desktop icon. Websites use the same format for favicon.ico. The registered media type is image/vnd.microsoft.icon, and many servers send image/x-icon instead. The related .cur extension is a cursor file with the same layout.',
      '.ico dosyası bir Windows simgesidir: aynı resmin farklı boyut ve renk derinliklerindeki bir ya da daha fazla sürümünü tutan küçük bir kapsayıcıdır. Windows, simgenin gösterildiği yere en uygun girdiyi seçer; örneğin başlık çubuğu için 16 x 16, büyük masaüstü simgesi için 256 x 256. Web siteleri favicon.ico için aynı biçimi kullanır. Kayıtlı medya türü image/vnd.microsoft.icon\'dur; birçok sunucu bunun yerine image/x-icon gönderir. İlgili .cur uzantısı aynı yapıyı kullanan bir imleç dosyasıdır.',
    ),
  },
  {
    q: t('What do the first 22 bytes of an ICO file mean?', 'Bir ICO dosyasının ilk 22 byte\'ı ne anlama gelir?'),
    a: t(
      'In a single-image icon, the first 22 bytes are the 6-byte ICONDIR followed by one 16-byte ICONDIRENTRY. ICONDIR offsets 0-1 are reserved (00 00), 2-3 are the type (01 00 for an icon, 02 00 for a cursor) and 4-5 are the image count. In the entry, byte 0 is the width and byte 1 the height (0 means 256), byte 2 is the palette colour count (0 with no palette, or 256 or more colours) and byte 3 is reserved. Entry bytes 4-5 are the colour planes and 6-7 the bits per pixel; a cursor stores the hotspot X and Y there instead. Entry bytes 8-11 hold the image data size and 12-15 its offset from the start of the file. For example, 00 00 01 00 01 00 08 08 00 00 01 00 20 00 5D 00 00 00 16 00 00 00 is one 8 x 8, 32-bit image of 93 bytes at offset 22.',
      'Tek görüntülü bir simgede ilk 22 byte, 6 byte\'lık ICONDIR ve onu izleyen 16 byte\'lık tek bir ICONDIRENTRY\'dir. ICONDIR\'in 0–1. ofsetleri ayrılmıştır (00 00), 2–3. ofsetler türdür (simge için 01 00, imleç için 02 00) ve 4–5. ofsetler görüntü sayısıdır. Girdide 0. byte genişlik, 1. byte yüksekliktir (0, 256 demektir); 2. byte palet renk sayısıdır (palet yoksa ya da 256 veya daha çok renk varsa 0) ve 3. byte ayrılmıştır. Girdinin 4–5. byte\'ları renk düzlemi sayısı, 6–7. byte\'ları piksel başına bit sayısıdır; imleç bu alanlarda bunun yerine etkin noktanın X ve Y koordinatlarını saklar. Girdinin 8–11. byte\'ları görüntü verisinin boyutunu, 12–15. byte\'ları dosya başından itibaren ofsetini tutar. Örneğin 00 00 01 00 01 00 08 08 00 00 01 00 20 00 5D 00 00 00 16 00 00 00, 22. ofsette duran 93 byte\'lık, 8 x 8 boyutlu ve 32 bitlik tek bir görüntüyü gösterir.',
    ),
  },
  {
    q: t('How can I tell whether an icon image is BMP or PNG?', 'Bir simge görüntüsünün BMP mi PNG mi olduğu nasıl anlaşılır?'),
    a: t(
      'Read the first 4 bytes at the entry\'s data offset: 89 50 4E 47 means PNG, and 28 00 00 00 (a BITMAPINFOHEADER size of 40) means BMP. ICONDIRENTRY has no field that says which one it is. PNG is common for 256 x 256 images because the BMP form is large: 32-bit pixels, the AND mask and the 40-byte header take 270,376 bytes at that size.',
      'Girdinin veri ofsetindeki ilk 4 byte\'a bakın: 89 50 4E 47 PNG, 28 00 00 00 (40 değerli BITMAPINFOHEADER boyutu) ise BMP demektir. ICONDIRENTRY\'de hangisi olduğunu söyleyen bir alan yoktur. 256 x 256 görüntülerde PNG yaygındır, çünkü BMP biçimi büyüktür: bu boyutta 32 bitlik pikseller, AND maskesi ve 40 byte\'lık başlık birlikte 270.376 byte tutar.',
    ),
  },
  {
    q: t('Can I inspect an ICO or CUR file on this site?', 'Bir ICO ya da CUR dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here to see ICONDIR, every ICONDIRENTRY and each embedded BMP or PNG image mapped to its bytes, with PNG CRC-32 values checked. The file is parsed in your browser and never leaves it; at most 1024 directory entries are read.',
      'Evet: dosyayı burada açtığınızda ICONDIR, her ICONDIRENTRY ve gömülü her BMP ya da PNG görüntüsü byte\'larıyla eşleştirilir, PNG CRC-32 değerleri de denetlenir. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; en fazla 1024 dizin kaydı okunur.',
    ),
  },
];
