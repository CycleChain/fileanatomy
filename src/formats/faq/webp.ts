import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a WebP file?', 'Bir WebP dosyası nasıl tanınır?'),
    a: t(
      'A WebP file starts with "RIFF" (52 49 46 46) at offset 0, a 4-byte size at offset 4, and "WEBP" (57 45 42 50) at offset 8. The first chunk at offset 12 is VP8 (lossy), VP8L (lossless) or VP8X (extended).',
      'WebP dosyası 0. ofsette "RIFF" (52 49 46 46), 4. ofsette 4 byte\'lık boyut ve 8. ofsette "WEBP" (57 45 42 50) ile başlar. 12. ofsetteki ilk chunk VP8 (kayıplı), VP8L (kayıpsız) ya da VP8X (genişletilmiş) olur.',
    ),
  },
  {
    q: t('What is the structure of a WebP file?', 'WebP dosyasının yapısı nasıldır?'),
    a: t(
      'WebP is a RIFF container: a 12-byte header followed by chunks, each with a 4-byte FourCC, a 4-byte size and the data, padded with one zero byte when the size is odd. The extended format adds VP8X, ICCP, ANIM, ANMF, ALPH, EXIF and XMP chunks around the image data.',
      'WebP bir RIFF kapsayıcısıdır: 12 byte\'lık başlığın ardından chunk\'lar gelir; her birinde 4 byte FourCC, 4 byte boyut ve veri bulunur, boyut tekse sona bir sıfır byte eklenir. Genişletilmiş biçim, görüntü verisinin çevresine VP8X, ICCP, ANIM, ANMF, ALPH, EXIF ve XMP chunk\'larını ekler.',
    ),
  },
  {
    q: t('What byte order does WebP use?', 'WebP hangi byte sırasını kullanır?'),
    a: t(
      'All RIFF sizes and header integers are little-endian. The RIFF size at offset 4 counts the bytes after it, so it equals the file size minus 8.',
      'Tüm RIFF boyutları ve başlıktaki tamsayılar little-endian\'dır. 4. ofsetteki RIFF boyutu kendisinden sonraki byte\'ları sayar, yani dosya boyutunun 8 eksiğidir.',
    ),
  },
  {
    q: t('How large can a WebP image be?', 'Bir WebP görüntüsü en fazla ne kadar büyük olabilir?'),
    a: t(
      'VP8 stores width and height in 14 bits, so a lossy image is at most 16383 x 16383 pixels; VP8L stores them minus one in 14 bits, so a lossless image reaches 16384 x 16384. VP8X stores the canvas size minus one in 24 bits, but width times height must not exceed 2^32 - 1, and the whole file is limited by the 32-bit RIFF size.',
      'VP8 genişlik ve yüksekliği 14 bitte saklar, bu yüzden kayıplı bir görüntü en fazla 16383 x 16383 piksel olabilir; VP8L ise bunları bir eksiğiyle 14 bitte tuttuğu için kayıpsız görüntü 16384 x 16384\'e ulaşır. VP8X tuval boyutunu bir eksiğiyle 24 bitte tutar, ancak genişlik çarpı yükseklik 2^32 - 1\'i aşamaz ve dosyanın tamamı 32 bitlik RIFF boyutuyla sınırlıdır.',
    ),
  },
  {
    q: t('Does WebP have a checksum?', 'WebP dosyasında sağlama (checksum) var mı?'),
    a: t(
      'No. The RIFF container has no checksum or CRC, so integrity can only be judged from sizes and signatures: the RIFF size against the real file size, the VP8 start code 9D 01 2A and the VP8L signature byte 0x2F.',
      'Hayır. RIFF kapsayıcısında sağlama ya da CRC yoktur; bütünlük ancak boyutlar ve imzalardan anlaşılabilir: RIFF boyutunun gerçek dosya boyutuyla tutması, VP8 başlangıç kodu 9D 01 2A ve VP8L imza byte\'ı 0x2F.',
    ),
  },
  {
    q: t('How does WebP differ from PNG and JPEG?', 'WebP\'nin PNG ve JPEG\'den farkı nedir?'),
    a: t(
      'WebP offers both lossy (VP8) and lossless (VP8L) compression, alpha and animation in one format, while ordinary JPEG files are lossy with no alpha and PNG is lossless only. PNG protects every chunk with a CRC-32, whereas WebP chunks carry no checksum.',
      'WebP kayıplı (VP8) ve kayıpsız (VP8L) sıkıştırmayı, alfa kanalını ve animasyonu tek biçimde sunar; sıradan JPEG dosyaları kayıplıdır ve alfa içermez, PNG ise yalnızca kayıpsızdır. PNG her chunk\'ı CRC-32 ile korurken WebP chunk\'larında sağlama yoktur.',
    ),
  },
  {
    q: t('What usually goes wrong in a broken WebP file?', 'Bozuk bir WebP dosyasında genellikle ne yanlış olur?'),
    a: t(
      'Truncated downloads leave a RIFF size larger than the file, and a missing pad byte after an odd-sized chunk shifts every following chunk. Bytes after the end given by the RIFF size should not be there; readers ignore them, so they often go unnoticed.',
      'Yarım kalan indirmelerde RIFF boyutu dosyadan büyük kalır; boyutu tek olan bir chunk\'tan sonra dolgu byte\'ı eksikse sonraki tüm chunk\'lar kayar. RIFF boyutunun gösterdiği sonun ötesinde byte bulunmamalıdır; okuyucular bunları yok saydığı için çoğu zaman fark edilmez.',
    ),
  },
  {
    q: t('Can I inspect a WebP file on this site?', 'Bir WebP dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open the file here and every chunk, VP8X flag, ANIM and ANMF frame field is mapped to its bytes, with the RIFF size compared against the file. The file is parsed in your browser and never leaves it; VP8 partitions and VP8L transforms are shown as one field each.',
      'Evet: dosyayı burada açtığınızda her chunk, VP8X bayrağı, ANIM ve ANMF kare alanı ilgili byte\'larıyla eşleştirilir, RIFF boyutu da dosyayla karşılaştırılır. Dosya tarayıcınızda çözümlenir ve tarayıcıdan hiç çıkmaz; VP8 bölümleri ve VP8L dönüşümleri tek alan olarak gösterilir.',
    ),
  },
];
