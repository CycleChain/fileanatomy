import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a PIF image from its bytes?', 'Bir PIF görüntüsünü byte’larından nasıl tanırım?'),
    a: t(
      'A Portable Image Format file starts with the four bytes 50 49 46 00, the letters "PIF" and a zero byte. The 16-bit image type at offset 12 is one of eight codes such as 0x433C (RGB888) or 0x4952 (indexed with an RGB888 colour table), and the compression at offset 26 is 0 or 0x7DDE.',
      'Portable Image Format dosyası 50 49 46 00 byte’larıyla, yani "PIF" harfleri ve bir sıfır byte’ıyla başlar. 12. ofsetteki 16 bitlik görüntü türü 0x433C (RGB888) ya da 0x4952 (RGB888 renk tablolu indeksli) gibi sekiz koddan biridir; 26. ofsetteki sıkıştırma 0 ya da 0x7DDE’dir.',
    ),
  },
  {
    q: t('What is the structure of a PIF file?', 'PIF dosyasının yapısı nedir?'),
    a: t(
      'A 12-byte file header (signature, file size, pixel data offset), a 16-byte information header (image type, bits per pixel, width, height, image size, colour table size, compression), an optional colour table at offset 0x1C, then the pixel data. All numbers are little-endian, and both headers have a fixed size.',
      '12 byte’lık dosya başlığı (imza, dosya boyutu, piksel verisi ofseti), 16 byte’lık bilgi başlığı (görüntü türü, piksel başına bit, genişlik, yükseklik, görüntü boyutu, renk tablosu boyutu, sıkıştırma), 0x1C ofsetinde isteğe bağlı bir renk tablosu ve ardından piksel verisi. Tüm sayılar little-endian’dır ve iki başlığın boyutu sabittir.',
    ),
  },
  {
    q: t('How does PIF run-length encoding work?', 'PIF run-length kodlaması nasıl çalışır?'),
    a: t(
      'When the compression field is 0x7DDE, the pixel data is a series of packets led by a signed count byte. A positive count n means the next pixel is drawn n times; a negative count -n means n raw pixels follow. A count of zero is illegal. In the sample, 08 01 paints eight pixels of colour 1.',
      'Sıkıştırma alanı 0x7DDE olduğunda piksel verisi, işaretli bir sayaç byte’ıyla başlayan paketlerden oluşur. Pozitif n sayısı sonraki pikselin n kez çizileceğini, negatif -n sayısı n ham pikselin geleceğini söyler. Sıfır geçersizdir. Örnekte 08 01, 1 numaralı renkte sekiz piksel boyar.',
    ),
  },
  {
    q: t('Which colour modes does PIF support?', 'PIF hangi renk kiplerini destekler?'),
    a: t(
      'Direct RGB888 (24 bit), RGB565 (16 bit) and RGB332 (8 bit), a 4-bit mode with 16 fixed Windows/IBM colours, 1-bit black and white, and indexed images of up to 8 bits per pixel whose colour table stores RGB888, RGB565 or RGB332 entries.',
      'Doğrudan RGB888 (24 bit), RGB565 (16 bit) ve RGB332 (8 bit), 16 sabit Windows/IBM rengiyle 4 bitlik bir kip, 1 bitlik siyah beyaz ve renk tablosu RGB888, RGB565 ya da RGB332 girdileri tutan, piksel başına en fazla 8 bitlik indeksli görüntüler.',
    ),
  },
  {
    q: t('Is the PIF colour table size counted in bytes or colours?', 'PIF renk tablosu boyutu byte mı, renk mi sayar?'),
    a: t(
      'In bytes. The image type says how many bytes make up one colour: 3 for RGB888, 2 for RGB565 and 1 for RGB332. The sample’s table is 12 bytes of RGB888, so it holds 4 colours. Non-indexed types store 0 and have no table.',
      'Byte cinsinden. Bir rengin kaç byte olduğunu görüntü türü söyler: RGB888 için 3, RGB565 için 2, RGB332 için 1. Örnekteki tablo 12 byte RGB888’dir, yani 4 renk tutar. İndeksli olmayan türler 0 yazar ve tablo taşımaz.',
    ),
  },
];
