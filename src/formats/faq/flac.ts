import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a FLAC file from its bytes?', 'Bir FLAC dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A native FLAC file starts with the 4-byte signature fLaC (66 4C 61 43) at offset 0, immediately followed by the mandatory STREAMINFO metadata block. Some tagging programs put an ID3v2 tag ("ID3") in front; the signature then follows the tag. The FLAC format does not define that tag, but common players skip it.',
      'Yerel bir FLAC dosyası 0. ofsette 4 byte’lık fLaC imzasıyla (66 4C 61 43) başlar ve hemen ardından zorunlu STREAMINFO meta veri bloğu gelir. Bazı etiketleme programları öne bir ID3v2 etiketi ("ID3") koyar; imza o zaman etiketten sonra gelir. FLAC biçimi bu etiketi tanımlamaz, ama yaygın oynatıcılar onu atlar.',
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
  {
    q: t('What is in the FLAC header?', 'FLAC başlığında neler var?'),
    a: t(
      'The first 42 bytes of a FLAC file are the fLaC signature (4 bytes), the STREAMINFO block header (4 bytes: 00 00 00 22, or 80 00 00 22 when no other metadata block follows) and the 34-byte STREAMINFO body. From offset 8 the body holds the minimum and maximum block size (16 bits each), the minimum and maximum frame size (24 bits each, 0 means unknown), the sample rate (20 bits), channels minus 1 (3 bits), bits per sample minus 1 (5 bits), the total sample count (36 bits) and the MD5 of the decoded audio (16 bytes, offsets 26 to 41). In this site’s sample, tone.flac, STREAMINFO decodes to 512-sample blocks, 8000 Hz, 1 channel, 16 bits and 1600 samples.',
      'Bir FLAC dosyasının ilk 42 byte’ı fLaC imzası (4 byte), STREAMINFO blok başlığı (4 byte: 00 00 00 22, ardından başka meta veri bloğu gelmiyorsa 80 00 00 22) ve 34 byte’lık STREAMINFO gövdesidir. Gövde ofset 8’den itibaren en küçük ve en büyük blok boyutunu (her biri 16 bit), en küçük ve en büyük çerçeve boyutunu (her biri 24 bit, 0 bilinmiyor demektir), örnekleme hızını (20 bit), kanal sayısı eksi 1’i (3 bit), örnek başına bit eksi 1’i (5 bit), toplam örnek sayısını (36 bit) ve çözülmüş sesin MD5’ini (16 byte, ofset 26–41) tutar. Bu sitenin örneği tone.flac’ta STREAMINFO; 512 örneklik bloklar, 8000 Hz, 1 kanal, 16 bit ve 1600 örnek olarak çözülür.',
    ),
  },
  {
    q: t('What block size does FLAC use?', 'FLAC hangi blok boyutunu kullanır?'),
    a: t(
      'The reference encoder uses 4096 samples per block at compression levels 3 to 8, including the default level 5, and 1152 samples at levels 0 to 2. STREAMINFO stores the minimum and maximum block size at offsets 8 and 10; equal values mean a fixed block size. Each frame header also carries a 4-bit block size code: 0001 means 192, 0010 to 0101 mean 576 × 2^(n−2), 1000 to 1111 mean 256 × 2^(n−8), and 0110 or 0111 mean that an 8-bit or 16-bit value of block size minus 1 follows. The streamable subset limits blocks to 16384 samples, and to 4608 samples when the sample rate is 48 kHz or less.',
      'Referans kodlayıcı, varsayılan seviye 5 dahil 3–8 sıkıştırma seviyelerinde blok başına 4096 örnek, 0–2 seviyelerinde ise 1152 örnek kullanır. STREAMINFO en küçük ve en büyük blok boyutunu ofset 8 ve 10’da saklar; iki değer eşitse blok boyutu sabittir. Her çerçeve başlığında da 4 bitlik bir blok boyutu kodu bulunur: 0001 192 demektir, 0010–0101 576 × 2^(n−2), 1000–1111 256 × 2^(n−8) demektir; 0110 ya da 0111 ise ardından blok boyutu eksi 1’i tutan 8 ya da 16 bitlik bir değer geldiğini gösterir. Akışa uygun alt küme (streamable subset) blokları 16384 örnekle, örnekleme hızı 48 kHz ya da daha düşükse 4608 örnekle sınırlar.',
    ),
  },
  {
    q: t('Where are the FLAC source code and specification?', 'FLAC kaynak kodu ve belirtimi nerede?'),
    a: t(
      'The reference implementation is libFLAC, maintained by the Xiph.Org Foundation at github.com/xiph/flac. libFLAC and libFLAC++ are under a BSD-style licence, and the flac and metaflac command-line tools are under the GPL. The format itself is specified in RFC 9639 (December 2024). This page also offers its own description of the FLAC layout as an ImHex pattern (flac.hexpat) and a Kaitai Struct file (flac.ksy).',
      'Referans uygulama, Xiph.Org Foundation’ın github.com/xiph/flac adresinde sürdürdüğü libFLAC’tır. libFLAC ve libFLAC++ BSD tarzı bir lisansla, flac ve metaflac komut satırı araçları ise GPL ile dağıtılır. Biçimin kendisi RFC 9639’da (Aralık 2024) tanımlanmıştır. Bu sayfa FLAC yapısının kendi tanımını da bir ImHex deseni (flac.hexpat) ve bir Kaitai Struct dosyası (flac.ksy) olarak sunar.',
    ),
  },
];
