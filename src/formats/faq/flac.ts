import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a FLAC file from its bytes?', 'Bir FLAC dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A native FLAC file starts with the 4-byte signature fLaC (66 4C 61 43) at offset 0, immediately followed by the mandatory STREAMINFO metadata block.',
      'Yerel bir FLAC dosyası 0. ofsette 4 byte’lık fLaC imzasıyla (66 4C 61 43) başlar ve hemen ardından zorunlu STREAMINFO meta veri bloğu gelir.',
    ),
  },
  {
    q: t('What is the structure of a FLAC file?', 'FLAC dosyasının yapısı nasıldır?'),
    a: t(
      'After the signature come one or more metadata blocks, STREAMINFO first, then optional SEEKTABLE, VORBIS_COMMENT, PICTURE, APPLICATION, CUESHEET and PADDING. Each block has a 4-byte header with a last-block flag, a 7-bit type and a 24-bit length; audio frames follow the last block.',
      'İmzadan sonra bir veya daha fazla meta veri bloğu gelir: önce STREAMINFO, ardından isteğe bağlı SEEKTABLE, VORBIS_COMMENT, PICTURE, APPLICATION, CUESHEET ve PADDING. Her bloğun son blok bayrağı, 7 bit tür ve 24 bit uzunluk taşıyan 4 byte’lık bir başlığı vardır; ses çerçeveleri son bloktan sonra başlar.',
    ),
  },
  {
    q: t('What byte order does FLAC use?', 'FLAC hangi byte sırasını kullanır?'),
    a: t(
      'FLAC is big-endian and bit-packed, most significant bit first. The one exception is VORBIS_COMMENT, whose vendor and comment lengths are 32-bit little-endian, inherited from the Vorbis comment format.',
      'FLAC big-endian ve bit düzeyinde paketlidir, en anlamlı bit önce gelir. Tek istisna VORBIS_COMMENT’tir: Vorbis yorum biçiminden gelen üretici ve yorum uzunlukları 32 bit little-endian’dır.',
    ),
  },
  {
    q: t('What limits does the FLAC format have?', 'FLAC biçiminin sınırları nelerdir?'),
    a: t(
      'A metadata block can hold at most 16,777,215 bytes (24-bit length). STREAMINFO allows 1 to 8 channels, 4 to 32 bits per sample, sample rates up to 1,048,575 Hz (20 bits), block sizes up to 65,535 samples and a 36-bit total sample count, where 0 means unknown.',
      'Bir meta veri bloğu en fazla 16.777.215 byte taşıyabilir (24 bit uzunluk). STREAMINFO 1–8 kanala, örnek başına 4–32 bite, 1.048.575 Hz’e kadar örnekleme hızına (20 bit), 65.535 örneğe kadar blok boyutuna ve 0’ın bilinmiyor anlamına geldiği 36 bit toplam örnek sayısına izin verir.',
    ),
  },
  {
    q: t('How does FLAC check integrity?', 'FLAC bütünlüğü nasıl denetler?'),
    a: t(
      'Each frame header ends with a CRC-8 (polynomial 0x07) and each frame ends with a CRC-16 (polynomial 0x8005) over the whole frame; STREAMINFO also stores an MD5 of the decoded audio. This site recomputes both frame CRCs and marks mismatches, but it does not decode audio, so the MD5 is shown and not verified.',
      'Her çerçeve başlığı bir CRC-8 (polinom 0x07) ile, her çerçeve de tüm çerçeveyi kapsayan bir CRC-16 (polinom 0x8005) ile biter; STREAMINFO ayrıca çözülmüş sesin MD5 değerini saklar. Bu site her iki çerçeve CRC’sini yeniden hesaplar ve uyuşmazlıkları işaretler; sesi çözmediği için MD5 yalnızca gösterilir, doğrulanmaz.',
    ),
  },
  {
    q: t('How do I find where a FLAC audio frame starts?', 'FLAC ses çerçevesinin nerede başladığını nasıl bulurum?'),
    a: t(
      'Every frame begins with the 15-bit sync code 111111111111100 followed by the blocking strategy bit, so the first two bytes are FF F8 for fixed block size streams or FF F9 for variable block size streams. Because these bytes can also appear inside audio data, a real frame is confirmed by a valid header CRC-8.',
      'Her çerçeve 15 bitlik 111111111111100 eşleme koduyla ve ardından gelen blok stratejisi bitiyle başlar; bu yüzden ilk iki byte sabit blok boyutlu akışlarda FF F8, değişken blok boyutlularda FF F9’dur. Bu byte’lar ses verisinin içinde de geçebildiği için gerçek bir çerçeve, geçerli bir başlık CRC-8’iyle doğrulanır.',
    ),
  },
  {
    q: t('What is the difference between FLAC and WAV?', 'FLAC ile WAV arasındaki fark nedir?'),
    a: t(
      'WAV usually stores raw PCM samples uncompressed in a little-endian RIFF container, while FLAC compresses the same samples losslessly with linear prediction and residual coding. Decoding a FLAC file gives back bit-identical PCM, which the stored MD5 lets decoders confirm.',
      'WAV genellikle ham PCM örneklerini sıkıştırmadan little-endian bir RIFF kabında saklar; FLAC ise aynı örnekleri doğrusal öngörü ve artık kodlamayla kayıpsız sıkıştırır. FLAC dosyası çözüldüğünde bit bit aynı PCM elde edilir; saklanan MD5 bunun doğrulanmasını sağlar.',
    ),
  },
  {
    q: t('How can I inspect a FLAC file on this site?', 'Bir FLAC dosyasını bu sitede nasıl incelerim?'),
    a: t(
      'Open the file on this page to see each metadata block field by field and the first 5,000 frames with their headers and recomputed CRCs; subframes and CUESHEET contents are shown as single fields. Everything is parsed in your browser and the file never leaves your device.',
      'Dosyayı bu sayfada açın; her meta veri bloğunu alan alan, ilk 5.000 çerçeveyi de başlıkları ve yeniden hesaplanan CRC’leriyle görürsünüz; alt çerçeveler ve CUESHEET içeriği tek alan olarak gösterilir. Her şey tarayıcınızda çözümlenir, dosya cihazınızdan çıkmaz.',
    ),
  },
];
