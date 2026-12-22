import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a WAV file from its bytes?', 'Bir WAV dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A WAV file starts with the ASCII signature RIFF (52 49 46 46) at offset 0, followed by a 4-byte size and the form type WAVE (57 41 56 45) at offset 8.',
      'WAV dosyası 0. ofsette ASCII RIFF imzasıyla (52 49 46 46) başlar; ardından 4 byte’lık bir boyut ve 8. ofsette WAVE form türü (57 41 56 45) gelir.',
    ),
  },
  {
    q: t('What is the structure of a WAV file?', 'WAV dosyasının yapısı nasıldır?'),
    a: t(
      'After the 12-byte RIFF header the file is a sequence of chunks, each with a 4-character ID, a 4-byte size and the data, plus one pad byte when the size is odd. A valid file needs a fmt chunk describing the audio and a data chunk holding the samples; LIST, fact, cue, bext and others are optional.',
      '12 byte’lık RIFF başlığından sonra dosya bloklardan oluşur; her blokta 4 karakterlik kimlik, 4 byte’lık boyut ve veri bulunur, boyut tek sayıysa bir dolgu byte’ı eklenir. Geçerli bir dosyada sesi tanımlayan fmt bloğu ve örnekleri taşıyan data bloğu olmalıdır; LIST, fact, cue, bext gibi bloklar isteğe bağlıdır.',
    ),
  },
  {
    q: t('Is WAV little-endian or big-endian?', 'WAV little-endian mı, big-endian mı?'),
    a: t(
      'RIFF WAV is little-endian: chunk sizes, fmt fields and multi-byte PCM samples are all stored least significant byte first. Its big-endian relative is AIFF, which starts with FORM instead of RIFF.',
      'RIFF WAV little-endian’dır: blok boyutları, fmt alanları ve çok byte’lı PCM örnekleri en düşük anlamlı byte önce gelecek şekilde saklanır. Big-endian akrabası AIFF’tir ve RIFF yerine FORM ile başlar.',
    ),
  },
  {
    q: t('What is the maximum size of a WAV file?', 'Bir WAV dosyası en fazla ne kadar büyük olabilir?'),
    a: t(
      'The RIFF and chunk sizes are unsigned 32-bit values, so a WAV file tops out at about 4 GiB: at most 4,294,967,295 bytes after the first 8. Larger recordings use RF64 or BW64, which replace the signature and store 64-bit sizes in a ds64 chunk; they have their own page on this site, RF64 / BW64.',
      'RIFF ve blok boyutları işaretsiz 32 bit değerlerdir; bu yüzden bir WAV dosyası yaklaşık 4 GiB ile sınırlıdır: ilk 8 byte’tan sonra en fazla 4.294.967.295 byte. Daha büyük kayıtlar imzayı değiştirip 64 bit boyutları ds64 bloğunda saklayan RF64 veya BW64 kullanır; bunların bu sitede kendi sayfası var: RF64 / BW64.',
    ),
  },
  {
    q: t('Does a WAV file have a checksum?', 'WAV dosyasında sağlama değeri var mı?'),
    a: t(
      'No. RIFF has no CRC or hash, so the only built-in consistency checks are the size fields: the RIFF size should equal the file size minus 8, and every chunk size should fit inside the file. This site compares the RIFF size with the real file size and flags chunks that run past the end.',
      'Hayır. RIFF’te CRC ya da özet yoktur; tek yerleşik tutarlılık denetimi boyut alanlarıdır: RIFF boyutu dosya boyutunun 8 eksiği olmalı ve her blok dosyanın içine sığmalıdır. Bu site RIFF boyutunu gerçek dosya boyutuyla karşılaştırır ve dosya sonunu aşan blokları işaretler.',
    ),
  },
  {
    q: t('What are the common WAV format variants?', 'Yaygın WAV biçim türleri nelerdir?'),
    a: t(
      'The format tag in the fmt chunk names the codec: 1 is integer PCM, 3 is IEEE float, 6 is A-law, 7 is µ-law and 0xFFFE is WAVE_FORMAT_EXTENSIBLE. EXTENSIBLE adds valid bits per sample, a speaker channel mask and a sub-format GUID whose first two bytes hold the real format tag.',
      'fmt bloğundaki biçim etiketi codec’i belirtir: 1 tamsayı PCM, 3 IEEE kayan nokta, 6 A-law, 7 µ-law, 0xFFFE ise WAVE_FORMAT_EXTENSIBLE’dır. EXTENSIBLE; geçerli örnek bitini, hoparlör kanal maskesini ve ilk iki byte’ı gerçek biçim etiketini taşıyan bir alt biçim GUID’ini ekler.',
    ),
  },
  {
    q: t('Why does a WAV file report the wrong length or refuse to play?', 'WAV dosyası neden yanlış süre gösterir ya da açılmaz?'),
    a: t(
      'The usual cause is a recorder that stopped before rewriting the header, leaving the RIFF or data size at 0, at 0xFFFFFFFF or at a stale value. Missing pad bytes after odd-sized chunks also shift every following chunk and confuse strict readers.',
      'En sık neden, başlığı yeniden yazmadan duran bir kayıt aracıdır; RIFF ya da data boyutu 0, 0xFFFFFFFF veya eski bir değerde kalır. Tek boyutlu bloklardan sonra eksik dolgu byte’ı da sonraki tüm blokları kaydırır ve katı okuyucuları şaşırtır.',
    ),
  },
  {
    q: t('How can I inspect a WAV file on this site?', 'Bir WAV dosyasını bu sitede nasıl incelerim?'),
    a: t(
      'Open the file on this page and every chunk is mapped to named fields: the RIFF header, fmt parameters, data frame count and duration, and LIST INFO text such as title and artist, and the broadcast fields of bext. Parsing runs in your browser and the file is never uploaded.',
      'Dosyayı bu sayfada açtığınızda her blok adlandırılmış alanlara ayrılır: RIFF başlığı, fmt parametreleri, data çerçeve sayısı ve süresi, başlık ve sanatçı gibi LIST INFO metinleri, bext içindeki yayıncılık alanları. Çözümleme tarayıcınızda çalışır, dosya hiçbir yere yüklenmez.',
    ),
  },
];
