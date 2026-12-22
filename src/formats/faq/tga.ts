import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a TGA file from its bytes?', 'Bir TGA dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'TGA has no magic number at the start. A TGA 2.0 file ends with the 18 bytes "TRUEVISION-XFILE." plus a zero byte. Older files can only be recognised by a header that makes sense: byte 2 is an image type of 1, 2, 3, 9, 10 or 11, the pixel depth at byte 16 is 8, 15, 16, 24 or 32, and the width and height at bytes 12 and 14 are not zero.',
      'TGA’nın başında sihirli sayı yoktur. TGA 2.0 dosyası "TRUEVISION-XFILE." ve bir sıfır byte’ından oluşan 18 byte ile biter. Eski dosyalar yalnızca tutarlı bir başlıktan tanınabilir: 2. byte 1, 2, 3, 9, 10 ya da 11 olan bir görüntü türüdür, 16. byte’taki piksel derinliği 8, 15, 16, 24 ya da 32’dir ve 12. ile 14. byte’lardaki genişlik ve yükseklik sıfır değildir.',
    ),
  },
  {
    q: t('How does TGA run-length encoding work?', 'TGA run-length kodlaması nasıl çalışır?'),
    a: t(
      'Image types 9, 10 and 11 split the pixels into packets. Each packet starts with one byte: when bit 7 is set, the next pixel is repeated (low 7 bits + 1) times; when it is clear, (low 7 bits + 1) literal pixels follow. A packet holds at most 128 pixels, and the specification says packets should not cross row boundaries.',
      '9, 10 ve 11 numaralı görüntü türleri pikselleri paketlere böler. Her paket bir byte ile başlar: bit 7 açıksa sonraki piksel (alt 7 bit + 1) kez tekrarlanır; kapalıysa (alt 7 bit + 1) düz piksel gelir. Bir paket en fazla 128 piksel taşır ve belirtim paketlerin satır sınırını aşmamasını söyler.',
    ),
  },
  {
    q: t('Why is my TGA upside down?', 'TGA dosyam neden ters görünüyor?'),
    a: t(
      'By default the first row in the file is the bottom row of the image. Bit 5 of the image descriptor (byte 17) flips that so the first row is the top. Readers that ignore the bit show the image upside down.',
      'Varsayılan olarak dosyadaki ilk satır görüntünün en alt satırıdır. Görüntü tanımlayıcısının (17. byte) 5. biti bunu çevirir ve ilk satır en üst satır olur. Bu biti yok sayan okuyucular görüntüyü ters gösterir.',
    ),
  },
  {
    q: t('In what order are the colour bytes stored?', 'Renk byte’ları hangi sırayla saklanır?'),
    a: t(
      'Little-endian BGR or BGRA: a 24-bit pixel is blue, green, red. 16-bit pixels pack 5 bits per channel as ARRRRRGG GGGBBBBB, read as a little-endian 16-bit value. The low 4 bits of the descriptor say how many of the bits are alpha. In a TGA 2.0 file with an extension area, the attributes type also has to be 3 or 4; with 0, 1 or 2 the image is opaque.',
      'Little-endian BGR ya da BGRA: 24 bitlik bir piksel mavi, yeşil, kırmızı sırasındadır. 16 bitlik pikseller kanal başına 5 bit kullanır ve ARRRRRGG GGGBBBBB olarak little-endian 16 bitlik değer biçiminde okunur. Tanımlayıcının alt 4 biti bunların kaçının alfa olduğunu söyler. Uzantı alanı olan bir TGA 2.0 dosyasında öznitelik türünün de 3 ya da 4 olması gerekir; 0, 1 ya da 2 ise görüntü opaktır.',
    ),
  },
  {
    q: t('What is in the TGA 2.0 extension area?', 'TGA 2.0 uzantı alanında ne var?'),
    a: t(
      'A fixed 495-byte block that the footer points to: author name and comments, a timestamp, job name and time, the software that wrote the file, a key colour, the pixel aspect ratio, gamma, offsets to a colour correction table, a thumbnail and a scan line table, and an attributes type that says whether there is usable alpha and whether it is premultiplied.',
      'Alt bilginin işaret ettiği sabit 495 byte’lık blok: yazar adı ve yorumları, zaman damgası, iş adı ve süresi, dosyayı yazan yazılım, anahtar renk, piksel en boy oranı, gama, renk düzeltme tablosuna, küçük resme ve satır tablosuna konumlar ve kullanılabilir alfa olup olmadığını, varsa önceden çarpılıp çarpılmadığını söyleyen bir öznitelik türü.',
    ),
  },
  {
    q: t('What is a TGA file (.tga, Targa)?', 'TGA dosyası (.tga, Targa) nedir?'),
    a: t(
      'A raster image format that Truevision created in 1984 for its TARGA graphics cards. TARGA stands for Truevision Advanced Raster Graphics Adapter. A .tga file stores uncompressed or run-length encoded pixels, with up to 8 bits of alpha per pixel. Game engines and 3D tools still use it for textures because it is simple to read and write.',
      'Truevision’ın 1984’te TARGA grafik kartları için geliştirdiği bir raster görüntü biçimi. TARGA, Truevision Advanced Raster Graphics Adapter’ın kısaltmasıdır. Bir .tga dosyası pikselleri sıkıştırmasız ya da run-length kodlamalı olarak, piksel başına 8 bite kadar alfa ile saklar. Oyun motorları ve 3D araçlar, okuması ve yazması kolay olduğu için onu doku olarak hâlâ kullanır.',
    ),
  },
  {
    q: t('What are the 18 bytes of the TGA header?', 'TGA başlığının 18 byte’ı nelerdir?'),
    a: t(
      'Every TGA file starts with an 18-byte header of single bytes and little-endian 16-bit values. Byte 0 is the image ID length, byte 1 the colour map type (0 or 1) and byte 2 the image type. Bytes 3 to 7 describe the colour map: first entry index (uint16), length (uint16) and entry size in bits. Bytes 8 to 15 are the X origin, Y origin, width and height, each a little-endian uint16. Byte 16 is the pixel depth and byte 17 the image descriptor. The image ID, the colour map and the pixel data follow in that order. This site’s sample starts 0C 00 0A 00 00 00 00 00 00 00 00 00 08 00 04 00 18 20: a 12-byte image ID, no colour map, type 10 (run-length true-colour), an 8 x 4 image at 24 bits per pixel, and descriptor 20 (first row at the top, no alpha bits).',
      'Her TGA dosyası tek byte’lık ve little-endian 16 bitlik değerlerden oluşan 18 byte’lık bir başlıkla başlar. Byte 0 görüntü kimliği uzunluğu, byte 1 renk haritası türü (0 ya da 1), byte 2 görüntü türüdür. Byte 3 ile 7 arası renk haritasını tanımlar: ilk girdi indeksi (uint16), uzunluk (uint16) ve bit cinsinden girdi boyutu. Byte 8 ile 15 arası X başlangıcı, Y başlangıcı, genişlik ve yüksekliktir; her biri little-endian uint16’dır. Byte 16 piksel derinliği, byte 17 görüntü tanımlayıcısıdır. Ardından görüntü kimliği, renk haritası ve piksel verisi bu sırayla gelir. Bu sitenin örneği 0C 00 0A 00 00 00 00 00 00 00 00 00 08 00 04 00 18 20 ile başlar: 12 byte’lık görüntü kimliği, renk haritası yok, tür 10 (run-length gerçek renk), piksel başına 24 bitle 8 x 4 boyutlu bir görüntü ve 20 tanımlayıcısı (ilk satır en üstte, alfa biti yok).',
    ),
  },
  {
    q: t('What do TGA image types 1, 2, 3, 9, 10 and 11 mean?', 'TGA görüntü türleri 1, 2, 3, 9, 10 ve 11 ne anlama gelir?'),
    a: t(
      'Byte 2 of the header holds the type. 1 is colour-mapped, 2 is true-colour and 3 is greyscale, all uncompressed. 9, 10 and 11 are the same three kinds with run-length encoding. 0 means the file has no image data.',
      'Tür, başlığın 2. byte’ındadır. 1 renk haritalı, 2 gerçek renkli, 3 gri tonlamalıdır; üçü de sıkıştırmasızdır. 9, 10 ve 11 aynı üç türün run-length kodlamalı hâlleridir. 0, dosyada görüntü verisi olmadığı anlamına gelir.',
    ),
  },
  {
    q: t('How do I tell a TGA 2.0 file from TGA 1.0?', 'TGA 2.0 dosyasını TGA 1.0’dan nasıl ayırırım?'),
    a: t(
      'Read the last 26 bytes. A TGA 2.0 file ends with a footer: the extension area offset (uint32), the developer directory offset (uint32) and the 18 bytes "TRUEVISION-XFILE." with a zero byte. An offset of 0 means that area is absent. Without the signature, the file is TGA 1.0.',
      'Son 26 byte’ı okuyun. Bir TGA 2.0 dosyası bir alt bilgiyle biter: uzantı alanı konumu (uint32), geliştirici dizini konumu (uint32) ve sıfır byte’ıyla birlikte 18 byte’lık "TRUEVISION-XFILE." metni. 0 değerli bir konum, o alanın bulunmadığını gösterir. İmza yoksa dosya TGA 1.0’dır.',
    ),
  },
];
