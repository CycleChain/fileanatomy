import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .tim file?', '.tim dosyası nedir?'),
    a: t(
      'TIM is the texture and image format of the original Sony PlayStation. A file holds one image ready to be copied into the console’s 1024 × 512 frame buffer (VRAM): an 8-byte header, an optional colour look-up table (CLUT) block and an image block, each block telling where in VRAM it goes.',
      'TIM, ilk Sony PlayStation’ın doku ve görüntü formatıdır. Bir dosya, konsolun 1024 × 512 kare arabelleğine (VRAM) kopyalanmaya hazır tek bir görüntü taşır: 8 byte’lık başlık, isteğe bağlı bir renk arama tablosu (CLUT) bloğu ve bir görüntü bloğu; her blok VRAM’de nereye gideceğini söyler.',
    ),
  },
  {
    q: t('How do I recognise a TIM file from its bytes?', 'Bir TIM dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with 10 00 00 00: ID 0x10, version 0 and two zero bytes. The next 32-bit little-endian value is the flags word: bits 0-2 hold a mode of 0 to 4 and bit 3 (0x08) may be set. The bits above should be 0, but some files have leftover values there. The first block’s length at offset 8 equals 12 plus width × height × 2 from its own header.',
      '10 00 00 00 ile başlar: 0x10 kimliği, 0 sürümü ve iki sıfır byte. Sonraki 32 bitlik little-endian değer bayrak sözcüğüdür: 0-2. bitler 0 ile 4 arası bir mod tutar, 3. bit (0x08) açık olabilir. Üstteki bitler 0 olmalıdır, ama bazı dosyalarda orada eski değerler kalmıştır. 8 ofsetindeki ilk blok uzunluğu, kendi başlığındaki 12 artı genişlik × yükseklik × 2’ye eşittir.',
    ),
  },
  {
    q: t('What bit depths does TIM support?', 'TIM hangi bit derinliklerini destekler?'),
    a: t(
      'Bits 0-2 of the flags give the pixel mode: 0 is 4-bit and 1 is 8-bit, both indexed through a CLUT of 16 or 256 colours; 2 is 16-bit direct colour; 3 is 24-bit; 4 is mixed. Bit 3 says a CLUT block is present. The sample is mode 0 with a 16-colour CLUT, flags 0x08.',
      'Bayrakların 0-2. bitleri piksel modunu verir: 0 4 bit, 1 8 bittir; ikisi de 16 ya da 256 renkli bir CLUT üzerinden paletlidir. 2 16 bit doğrudan renk, 3 24 bit, 4 karışıktır. 3. bit bir CLUT bloğu olduğunu söyler. Örnek, 16 renkli CLUT’lu mod 0’dır: bayraklar 0x08.',
    ),
  },
  {
    q: t('Why is the TIM width smaller than the image?', 'TIM genişliği neden görüntüden küçük?'),
    a: t(
      'The width in the image block counts 16-bit VRAM units, not pixels. One unit holds four 4-bit pixels, two 8-bit pixels, one 16-bit pixel or two thirds of a 24-bit pixel. The sample’s width field is 4, which is 16 pixels at 4 bits each.',
      'Görüntü bloğundaki genişlik pikselleri değil, 16 bitlik VRAM birimlerini sayar. Bir birim dört 4 bitlik, iki 8 bitlik, bir 16 bitlik piksel ya da bir 24 bitlik pikselin üçte ikisini taşır. Örnekteki genişlik alanı 4’tür; bu, 4 bitlik 16 piksel eder.',
    ),
  },
  {
    q: t('How are TIM colours stored?', 'TIM renkleri nasıl saklanır?'),
    a: t(
      'CLUT entries and 16-bit pixels are little-endian 16-bit values: red in bits 0-4, green in 5-9, blue in 10-14 and the semi-transparency (STP) flag in bit 15. A value of 0x0000 is drawn fully transparent, so opaque black is written as 0x8000.',
      'CLUT girdileri ve 16 bitlik pikseller little-endian 16 bitlik değerlerdir: kırmızı bit 0-4’te, yeşil 5-9’da, mavi 10-14’te, yarı saydamlık (STP) bayrağı 15. bittedir. 0x0000 değeri tamamen saydam çizilir; bu yüzden opak siyah 0x8000 olarak yazılır.',
    ),
  },
];
