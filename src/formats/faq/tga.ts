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
      'Little-endian BGR or BGRA: a 24-bit pixel is blue, green, red. 16-bit pixels pack 5 bits per channel as ARRRRRGG GGGBBBBB, read as a little-endian 16-bit value. The low 4 bits of the descriptor say how many of the bits are alpha.',
      'Little-endian BGR ya da BGRA: 24 bitlik bir piksel mavi, yeşil, kırmızı sırasındadır. 16 bitlik pikseller kanal başına 5 bit kullanır ve ARRRRRGG GGGBBBBB olarak little-endian 16 bitlik değer biçiminde okunur. Tanımlayıcının alt 4 biti bunların kaçının alfa olduğunu söyler.',
    ),
  },
  {
    q: t('What is in the TGA 2.0 extension area?', 'TGA 2.0 uzantı alanında ne var?'),
    a: t(
      'A fixed 495-byte block that the footer points to: author name and comments, a timestamp, job name and time, the software that wrote the file, a key colour, the pixel aspect ratio, gamma, offsets to a colour correction table, a thumbnail and a scan line table, and whether the alpha channel is premultiplied.',
      'Alt bilginin işaret ettiği sabit 495 byte’lık blok: yazar adı ve yorumları, zaman damgası, iş adı ve süresi, dosyayı yazan yazılım, anahtar renk, piksel en boy oranı, gama, renk düzeltme tablosuna, küçük resme ve satır tablosuna konumlar ve alfa kanalının önceden çarpılmış olup olmadığı.',
    ),
  },
];
