import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an .aac file from its bytes?', 'Bir .aac dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A raw .aac file is a chain of ADTS frames. Each starts with the 12-bit sync word FFF, so the first two bytes are FF F1 (MPEG-4, no CRC) or FF F9 (MPEG-2, no CRC); FF F0 and FF F8 mean a CRC follows. Some files start with an ID3v2 tag ("ID3") before the first frame.',
      'Ham bir .aac dosyası ADTS çerçevelerinden oluşan bir zincirdir. Her biri 12 bitlik FFF eşzamanlama sözcüğüyle başlar; bu yüzden ilk iki byte FF F1 (MPEG-4, CRC yok) ya da FF F9’dur (MPEG-2, CRC yok); FF F0 ve FF F8 bir CRC geleceğini gösterir. Bazı dosyalar ilk çerçeveden önce bir ID3v2 etiketiyle ("ID3") başlar.',
    ),
  },
  {
    q: t('How is ADTS different from MP3 frames?', 'ADTS, MP3 çerçevelerinden nasıl farklıdır?'),
    a: t(
      'Both start with a run of 1 bits, but the two layer bits are always 00 in ADTS and never 00 in MP3. ADTS also stores the frame length directly in 13 bits, while an MP3 reader computes it from the bit rate and sample rate.',
      'İkisi de 1 bitlerinden oluşan bir diziyle başlar, ama iki katman biti ADTS’de her zaman 00, MP3’te hiçbir zaman 00 değildir. ADTS ayrıca çerçeve uzunluğunu doğrudan 13 bitte saklar; MP3 okuyucusu ise onu bit hızı ve örnekleme hızından hesaplar.',
    ),
  },
  {
    q: t('Why does an .aac file have no duration or cover art?', '.aac dosyasında neden süre ya da kapak resmi yok?'),
    a: t(
      'ADTS has no file header or index. A player has to walk the frames to find the duration, and seeking is approximate. Metadata and cover art need an ID3v2 tag in front, or the AAC stream has to be put in an MP4 (.m4a) container.',
      'ADTS’nin dosya başlığı ya da dizini yoktur. Oynatıcı süreyi bulmak için çerçeveleri tek tek gezmek zorundadır ve atlama yaklaşık olur. Meta veri ve kapak resmi için önde bir ID3v2 etiketi gerekir ya da AAC akışı bir MP4 (.m4a) kapsayıcısına konmalıdır.',
    ),
  },
  {
    q: t('What does the profile field mean?', 'Profil alanı ne anlama gelir?'),
    a: t(
      'It is the MPEG-4 audio object type minus 1: 0 Main, 1 LC (Low Complexity, by far the most common), 2 SSR, 3 LTP. HE-AAC streams usually signal LC here, and players detect the extra SBR data inside the frames.',
      'MPEG-4 ses nesne türü eksi 1’dir: 0 Main, 1 LC (Low Complexity, açık ara en yaygını), 2 SSR, 3 LTP. HE-AAC akışları burada genellikle LC bildirir ve oynatıcılar çerçevelerin içindeki ek SBR verisini kendileri bulur.',
    ),
  },
  {
    q: t('How long is one frame?', 'Bir çerçeve ne kadar sürer?'),
    a: t(
      'Each raw data block holds 1024 samples per channel. At 44 100 Hz that is about 23 ms; at 22 050 Hz, as in the sample, about 46 ms. Most encoders write one block per frame.',
      'Her ham veri bloğu kanal başına 1024 örnek taşır. 44 100 Hz’de bu yaklaşık 23 ms, örnekteki gibi 22 050 Hz’de yaklaşık 46 ms eder. Çoğu kodlayıcı çerçeve başına bir blok yazar.',
    ),
  },
];
