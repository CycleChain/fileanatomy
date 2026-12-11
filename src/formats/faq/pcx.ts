import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a PCX file from its bytes?', 'Bir PCX dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A PCX file starts with the byte 0x0A (the ZSoft manufacturer code), then a version of 0, 2, 3, 4 or 5, an encoding byte of 1 for RLE, and the bits per pixel (1, 2, 4 or 8). One byte is a weak signature, so the rest of the 128-byte header must agree: Xmax not below Xmin, 1 to 4 colour planes, and bytes per line at offset 66 large enough for the width.',
      'PCX dosyası 0x0A byte’ıyla (ZSoft üretici kodu) başlar; ardından 0, 2, 3, 4 ya da 5 olan sürüm, RLE için 1 olan kodlama byte’ı ve piksel başına bit (1, 2, 4 ya da 8) gelir. Tek byte zayıf bir imzadır; bu yüzden 128 byte’lık başlığın geri kalanı da tutmalıdır: Xmax Xmin’den küçük olmamalı, 1 ile 4 arası renk düzlemi bulunmalı ve 66 ofsetindeki satır başına byte genişliğe yetmelidir.',
    ),
  },
  {
    q: t('How does PCX run-length encoding work?', 'PCX run-length kodlaması nasıl çalışır?'),
    a: t(
      'Each scan line is decoded byte by byte. When the top two bits of a byte are set (0xC0 to 0xFF), its low 6 bits are a count from 0 to 63 and the next byte is repeated that many times. Any other byte is one literal data byte. So a single pixel of value 0xC0 or higher costs two bytes (C1 xx); that is why photos can grow instead of shrink.',
      'Her tarama satırı byte byte çözülür. Bir byte’ın üst iki biti açıksa (0xC0–0xFF), alt 6 biti 0 ile 63 arası bir sayıdır ve sonraki byte o kadar tekrarlanır. Diğer her byte tek bir düz veri byte’ıdır. Bu yüzden 0xC0 ya da daha büyük değerli tek bir piksel iki byte tutar (C1 xx); fotoğrafların küçülmek yerine büyüyebilmesinin nedeni budur.',
    ),
  },
  {
    q: t('Where is the palette in a 256-colour PCX?', '256 renkli bir PCX’te palet nerede?'),
    a: t(
      'At the very end. Version 5 files with 8 bits per pixel in one plane store a 0x0C marker byte and then 768 bytes: 256 colours of red, green and blue. Read it from the file size minus 769, not by decoding the image first. Images of 4 bits per pixel or fewer use the 16-colour EGA palette inside the header at offset 16 instead.',
      'En sonda. Tek düzlemde piksel başına 8 bit olan sürüm 5 dosyaları 0x0C işaretçi byte’ını, ardından 768 byte’ı saklar: kırmızı, yeşil ve maviden oluşan 256 renk. Paleti önce görüntüyü çözerek değil, dosya boyutundan 769 çıkararak okuyun. Piksel başına 4 bit ya da daha az olan görüntüler ise başlıkta 16 ofsetindeki 16 renkli EGA paletini kullanır.',
    ),
  },
  {
    q: t('How are 24-bit colours stored in PCX?', 'PCX’te 24 bit renkler nasıl saklanır?'),
    a: t(
      'As three planes of 8 bits. Each scan line holds the red values of the whole row, then the green values, then the blue values, each plane "bytes per line" long. The header says 8 bits per pixel and 3 colour planes, and there is no palette at the end.',
      'Üç adet 8 bitlik düzlem olarak. Her tarama satırı önce satırın tüm kırmızı değerlerini, sonra yeşil, sonra mavi değerlerini tutar; her düzlem "satır başına byte" uzunluğundadır. Başlık piksel başına 8 bit ve 3 renk düzlemi der ve sonda palet bulunmaz.',
    ),
  },
  {
    q: t('Why is the width Xmax − Xmin + 1?', 'Genişlik neden Xmax − Xmin + 1?'),
    a: t(
      'The header stores an image window, not a size: Xmin, Ymin, Xmax and Ymax at offsets 4 to 11, and the max values are inclusive. A 16 × 8 image has Xmax 15 and Ymax 7. Bytes per line can be larger than the width needs, because the specification wants an even count; the extra bytes at the end of each plane are padding.',
      'Başlık bir boyut değil, bir görüntü penceresi saklar: 4–11 ofsetlerinde Xmin, Ymin, Xmax ve Ymax; en büyük değerler dahildir. 16 × 8 bir görüntüde Xmax 15, Ymax 7’dir. Satır başına byte genişliğin gerektirdiğinden büyük olabilir, çünkü belirtim çift sayı ister; her düzlemin sonundaki fazla byte’lar dolgudur.',
    ),
  },
];
