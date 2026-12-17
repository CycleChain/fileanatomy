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
  {
    q: t('How do I find the sample rate of an AAC file?', 'Bir AAC dosyasının örnekleme hızını nasıl bulurum?'),
    a: t(
      'Read the 4-bit sampling frequency index in byte 2 of the ADTS header: (byte2 >> 2) & 0x0F. Index 0 to 12 means 96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000 and 7350 Hz; 13 and 14 are reserved, and 15 is not allowed in ADTS. In this site’s sample byte 2 is 5C, so the index is 7 and the rate is 22 050 Hz. For HE-AAC (SBR) the header usually shows half the output rate, for example 22 050 Hz for 44 100 Hz playback.',
      'ADTS başlığının 2. byte’ındaki 4 bitlik örnekleme frekansı indeksini okuyun: (byte2 >> 2) & 0x0F. 0–12 arası indeksler sırasıyla 96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000 ve 7350 Hz demektir; 13 ve 14 ayrılmıştır, 15 ise ADTS’de kullanılamaz. Bu sitenin örneğinde 2. byte 5C’dir; indeks 7, örnekleme hızı da 22 050 Hz olur. HE-AAC (SBR) akışlarında başlık genellikle çıkış hızının yarısını gösterir; örneğin 44 100 Hz çalınan ses için 22 050 Hz yazar.',
    ),
  },
  {
    q: t('What fields are in the ADTS header?', 'ADTS başlığında hangi alanlar var?'),
    a: t(
      'The ADTS header is 7 bytes, or 9 bytes when protection_absent is 0 and a 16-bit CRC follows. Its bit fields in order are: syncword (12 bits, FFF), ID (1 bit: 0 MPEG-4, 1 MPEG-2), layer (2 bits, always 00), protection_absent (1), profile (2), sampling frequency index (4), private bit (1), channel configuration (3), original/copy, home and two copyright bits (1 each), frame_length (13, header included), buffer fullness (11, 7FF means variable bit rate) and the number of raw data blocks minus 1 (2). Channel configuration 1 is mono, 2 stereo, 6 is 5.1 and 7 is 7.1; 0 means the layout is in a program config element. In this site’s sample, FF F1 5C 40 1A 3F FC decodes to MPEG-4 AAC LC, 22 050 Hz, mono, a 209-byte frame and buffer fullness 7FF.',
      'ADTS başlığı 7 byte’tır; protection_absent 0 olduğunda ardından 16 bitlik bir CRC geldiği için 9 byte olur. Bit alanları sırasıyla şunlardır: eşzamanlama sözcüğü (12 bit, FFF), ID (1 bit: 0 MPEG-4, 1 MPEG-2), katman (2 bit, her zaman 00), protection_absent (1), profil (2), örnekleme frekansı indeksi (4), özel bit (1), kanal yapılandırması (3), original/copy, home ve iki telif biti (her biri 1), frame_length (13, başlık dahil), arabellek doluluğu (11, 7FF değişken bit hızı demektir) ve ham veri bloğu sayısı eksi 1 (2). Kanal yapılandırması 1 mono, 2 stereo, 6 5.1, 7 ise 7.1’dir; 0, düzenin bir program config element içinde verildiğini gösterir. Bu sitenin örneğinde FF F1 5C 40 1A 3F FC; MPEG-4 AAC LC, 22 050 Hz, mono, 209 byte’lık çerçeve ve 7FF arabellek doluluğu olarak çözülür.',
    ),
  },
  {
    q: t('What is the difference between the .aac and .m4a file extensions?', '.aac ve .m4a dosya uzantıları arasındaki fark nedir?'),
    a: t(
      'Both usually hold the same AAC audio, but the wrapping differs. A .aac file is a raw ADTS stream: frames back to back, each with its own 7- or 9-byte header, and no index. An .m4a file is an MP4 container: it has an ftyp box type at offset 4, stores the decoder setup once as an AudioSpecificConfig in the esds box, and keeps duration, seek tables and tags in the moov box. Moving AAC audio between the two needs only remuxing, not re-encoding. A rare older .aac form, ADIF, starts with the 4 bytes "ADIF" (41 44 49 46) and has one header for the whole file.',
      'İkisi de genellikle aynı AAC sesini taşır, fark sarmalamadadır. .aac dosyası ham bir ADTS akışıdır: çerçeveler art arda gelir, her birinin kendi 7 ya da 9 byte’lık başlığı vardır ve dizin yoktur. .m4a dosyası ise bir MP4 kapsayıcısıdır: ofset 4’te ftyp kutu türü bulunur, kod çözücü ayarı esds kutusunda bir kez AudioSpecificConfig olarak saklanır; süre, atlama tabloları ve etiketler moov kutusundadır. AAC sesini ikisi arasında taşımak için yeniden kodlama gerekmez, kapsayıcıyı değiştirmek yeter. Nadir görülen eski bir .aac biçimi olan ADIF, 4 byte’lık "ADIF" (41 44 49 46) ile başlar ve tüm dosya için tek bir başlık taşır.',
    ),
  },
];
