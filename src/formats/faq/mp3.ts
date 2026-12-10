import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an MP3 file from its bytes?', 'Bir MP3 dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'MP3 has no mandatory file signature. Most files start with an ID3v2 tag, ASCII ID3 (49 44 33) at offset 0; otherwise the file starts directly with an MPEG frame header such as FF FB or FF FA for MPEG-1 Layer III, or FF F3 for MPEG-2 Layer III.',
      'MP3’ün zorunlu bir dosya imzası yoktur. Çoğu dosya 0. ofsette ASCII ID3 (49 44 33) ile başlayan bir ID3v2 etiketiyle açılır; yoksa dosya doğrudan bir MPEG çerçeve başlığıyla başlar: MPEG-1 Layer III için FF FB veya FF FA, MPEG-2 Layer III için FF F3 gibi.',
    ),
  },
  {
    q: t('What is the structure of an MP3 file?', 'MP3 dosyasının yapısı nasıldır?'),
    a: t(
      'An MP3 is a series of frames, each with a 4-byte header (11 sync bits set, then version, layer, bitrate, sample rate, padding and channel mode), an optional CRC, side information and audio data. Tags are wrapped around it: ID3v2 at the start and a 128-byte ID3v1 tag beginning with TAG at the end.',
      'MP3 bir çerçeve dizisidir; her çerçevede 4 byte’lık başlık (11 eşleme biti 1, ardından sürüm, katman, bit hızı, örnekleme hızı, dolgu ve kanal modu), isteğe bağlı CRC, yan bilgi ve ses verisi bulunur. Etiketler bunu çevreler: başta ID3v2, sonda TAG ile başlayan 128 byte’lık ID3v1 etiketi.',
    ),
  },
  {
    q: t('How is the length of an MP3 frame calculated?', 'MP3 çerçevesinin uzunluğu nasıl hesaplanır?'),
    a: t(
      'For MPEG-1 Layer III the frame length is floor(144 × bitrate / sample rate) + padding bytes, with the bitrate in bit/s; MPEG-2 and 2.5 Layer III use 72 instead of 144. For example, 128 kbps at 44,100 Hz gives 417 bytes, or 418 with the padding bit set.',
      'MPEG-1 Layer III için çerçeve uzunluğu, bit hızı bit/s cinsinden olmak üzere floor(144 × bit hızı / örnekleme hızı) + dolgu byte’ıdır; MPEG-2 ve 2.5 Layer III’te 144 yerine 72 kullanılır. Örneğin 44.100 Hz’de 128 kbps 417 byte, dolgu biti açıkken 418 byte eder.',
    ),
  },
  {
    q: t('What byte order and limits do MP3 headers use?', 'MP3 başlıkları hangi byte sırasını ve sınırları kullanır?'),
    a: t(
      'MPEG frame headers and ID3v2 fields are big-endian. MPEG-1 Layer III allows 32 to 320 kbps at 32, 44.1 or 48 kHz, MPEG-2 halves the sample rates and MPEG-2.5 quarters them; the ID3v2 tag size is a 28-bit syncsafe integer, so a tag can be at most 268,435,455 bytes plus its header.',
      'MPEG çerçeve başlıkları ve ID3v2 alanları big-endian’dır. MPEG-1 Layer III 32, 44,1 veya 48 kHz’de 32–320 kbps’ye izin verir; MPEG-2 örnekleme hızlarını yarıya, MPEG-2.5 dörtte bire indirir. ID3v2 etiket boyutu 28 bitlik syncsafe bir tamsayıdır; bu yüzden etiket, başlığı hariç en fazla 268.435.455 byte olabilir.',
    ),
  },
  {
    q: t('Does an MP3 file have a checksum?', 'MP3 dosyasında sağlama değeri var mı?'),
    a: t(
      'Only optionally: when the protection bit in a frame header is 0, a 16-bit CRC (polynomial 0x8005) follows the header, and for Layer III it covers header bytes 2 and 3 plus the side information. Most encoders leave it off, and nothing protects the audio data itself; this site recomputes the CRC for Layer III frames only.',
      'Yalnızca isteğe bağlı olarak: çerçeve başlığındaki koruma biti 0 ise başlıktan sonra 16 bitlik bir CRC (polinom 0x8005) gelir; Layer III’te bu CRC başlığın 2. ve 3. byte’larını ve yan bilgiyi kapsar. Çoğu kodlayıcı bunu kapalı bırakır ve ses verisinin kendisi korunmaz; bu site CRC’yi yalnızca Layer III çerçevelerinde yeniden hesaplar.',
    ),
  },
  {
    q: t('Why does a VBR MP3 show the wrong duration?', 'VBR bir MP3 neden yanlış süre gösterir?'),
    a: t(
      'With variable bitrate, players cannot compute the duration from the first frame’s bitrate, so encoders put a Xing or Info header in the first frame that can carry the total frame count, byte count and a 100-entry seek table. If that header is missing or stale after editing, duration and seeking go wrong.',
      'Değişken bit hızında oynatıcı süreyi ilk çerçevenin bit hızından hesaplayamaz; bu yüzden kodlayıcılar ilk çerçeveye toplam çerçeve sayısını, byte sayısını ve 100 girdilik bir arama tablosunu taşıyabilen bir Xing veya Info başlığı koyar. Bu başlık yoksa ya da düzenlemeden sonra eskimişse süre ve ileri sarma bozulur.',
    ),
  },
  {
    q: t('What is the difference between MP3 and AAC?', 'MP3 ile AAC arasındaki fark nedir?'),
    a: t(
      'MP3 is MPEG-1/2 Audio Layer III, while AAC is a newer codec defined in MPEG-2 Part 7 and MPEG-4 Part 3. Raw AAC streams use ADTS headers whose 12-bit sync word is followed by layer bits 00, so they usually start FF F1 or FF F9 (FF F0 or FF F8 with a CRC), whereas an MP3 frame always has a non-zero layer field.',
      'MP3, MPEG-1/2 Audio Layer III’tür; AAC ise MPEG-2 Part 7 ve MPEG-4 Part 3’te tanımlanan daha yeni bir codec’tir. Ham AAC akışları, 12 bitlik eşleme sözcüğünü 00 katman bitlerinin izlediği ADTS başlıkları kullanır, bu yüzden genellikle FF F1 veya FF F9 ile (CRC varsa FF F0 veya FF F8 ile) başlar; MP3 çerçevesinde ise katman alanı hiçbir zaman sıfır değildir.',
    ),
  },
  {
    q: t('How can I inspect an MP3 file on this site?', 'Bir MP3 dosyasını bu sitede nasıl incelerim?'),
    a: t(
      'Open the file on this page to see the ID3v2 frames, the Xing/Info header, the first 5,000 MPEG frames with their header fields and the ID3v1 tag; bytes where sync is lost are marked as one field. Free-format bitrate, APEv2 tags and VBRI headers are not mapped, and the file is parsed in your browser without being uploaded.',
      'Dosyayı bu sayfada açın; ID3v2 çerçevelerini, Xing/Info başlığını, ilk 5.000 MPEG çerçevesini başlık alanlarıyla ve ID3v1 etiketini görürsünüz; eşlemenin kaybolduğu byte’lar tek alan olarak işaretlenir. Serbest biçimli bit hızı, APEv2 etiketleri ve VBRI başlıkları eşlenmez; dosya yüklenmeden tarayıcınızda çözümlenir.',
    ),
  },
];
