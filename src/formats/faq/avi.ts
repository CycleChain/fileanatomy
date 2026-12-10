import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an AVI file from its bytes?', 'Bir AVI dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with "RIFF", a 32-bit little-endian size, and the form type "AVI " (with a trailing space) at offset 8. WAV and WebP use the same RIFF wrapper with "WAVE" and "WEBP" there instead.',
      '"RIFF", 32 bitlik little-endian bir boyut ve 8. konumda "AVI " (sonunda boşlukla) form türüyle başlar. WAV ve WebP aynı RIFF sarmalayıcısını orada "WAVE" ve "WEBP" ile kullanır.',
    ),
  },
  {
    q: t('How is an AVI file organised?', 'Bir AVI dosyası nasıl düzenlenir?'),
    a: t(
      'Everything is a chunk: a 4-character id, a 32-bit size and the data, padded to an even length. LIST chunks hold other chunks. LIST hdrl carries the main header (avih) and one LIST strl per stream; LIST movi carries the frames; idx1 at the end indexes them.',
      'Her şey bir parçadır: 4 karakterlik kimlik, 32 bitlik boyut ve çift uzunluğa doldurulan veri. LIST parçaları başka parçaları taşır. LIST hdrl ana başlığı (avih) ve her akış için bir LIST strl’yi, LIST movi kareleri taşır; sondaki idx1 bunları dizinler.',
    ),
  },
  {
    q: t('What do chunk ids like 00dc and 01wb mean?', '00dc ve 01wb gibi parça kimlikleri ne anlama gelir?'),
    a: t(
      'The first two digits are the stream number and the last two say what the chunk holds: dc a compressed video frame, db an uncompressed one, wb audio, pc a palette change. 00dc is a video frame of stream 0.',
      'İlk iki rakam akış numarasıdır, son ikisi parçanın ne taşıdığını söyler: dc sıkıştırılmış video karesi, db sıkıştırılmamış kare, wb ses, pc palet değişikliği. 00dc, 0 numaralı akışın bir video karesidir.',
    ),
  },
  {
    q: t('Why is there so much JUNK in an AVI file?', 'AVI dosyasında neden bu kadar JUNK var?'),
    a: t(
      'JUNK chunks are padding. Writers reserve room in the header for OpenDML super indexes that they fill in when recording ends, and align the movi list to a sector boundary. Readers skip them.',
      'JUNK parçaları dolgudur. Yazıcılar kayıt bitince dolduracakları OpenDML üst dizinleri için başlıkta yer ayırır ve movi listesini bir sektör sınırına hizalar. Okuyucular bunları atlar.',
    ),
  },
  {
    q: t('Can AVI files be larger than 2 GB?', 'AVI dosyaları 2 GB’tan büyük olabilir mi?'),
    a: t(
      'Not in the original format: RIFF sizes are 32-bit and the idx1 offsets are relative to movi. The OpenDML extension adds RIFF AVIX forms after the first one, each up to about 1 GB, with indx super indexes, and a dmlh header that holds the real frame count.',
      'Özgün formatta olamaz: RIFF boyutları 32 bittir ve idx1 konumları movi’ye görelidir. OpenDML uzantısı ilk formdan sonra her biri yaklaşık 1 GB’a kadar RIFF AVIX formları, indx üst dizinleri ve gerçek kare sayısını tutan bir dmlh başlığı ekler.',
    ),
  },
];
