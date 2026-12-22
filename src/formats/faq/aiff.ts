import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an AIFF file?', 'AIFF dosyası nedir?'),
    a: t(
      'AIFF (Audio Interchange File Format) is Apple’s container for sampled sound, usually uncompressed PCM. It is a FORM chunk with the form type AIFF or AIFC that holds a COMM chunk, which describes the audio, and an SSND chunk with the samples. Names, comments, markers and loops sit in chunks of their own.',
      'AIFF (Audio Interchange File Format), Apple’ın örneklenmiş ses için kapsayıcısıdır; içindeki ses çoğunlukla sıkıştırılmamış PCM’dir. Form türü AIFF ya da AIFC olan bir FORM bloğudur; içinde sesi tanımlayan COMM bloğu ve örnekleri taşıyan SSND bloğu bulunur. Adların, yorumların, işaretlerin ve döngülerin kendi blokları vardır.',
    ),
  },
  {
    q: t('How do I recognise an AIFF file from its bytes?', 'Bir AIFF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Look for 46 4F 52 4D (“FORM”) at offset 0 and 41 49 46 46 (“AIFF”) or 41 49 46 43 (“AIFC”) at offset 8. FORM alone is not enough: other IFF files, such as Amiga ILBM images and 8SVX sounds, start with it too.',
      '0 ofsetinde 46 4F 52 4D (“FORM”), 8 ofsetinde 41 49 46 46 (“AIFF”) ya da 41 49 46 43 (“AIFC”) arayın. FORM tek başına yetmez: Amiga’nın ILBM görüntüleri ve 8SVX sesleri gibi başka IFF dosyaları da onunla başlar.',
    ),
  },
  {
    q: t('What is the difference between AIFF and WAV?', 'AIFF ile WAV arasındaki fark nedir?'),
    a: t(
      'Mainly the byte order and the header fields; with the same PCM settings the sound is the same. AIFF starts with FORM and stores its numbers big-endian, WAV starts with RIFF and stores them little-endian. AIFF writes the sample rate as an 80-bit floating-point number, WAV as a 32-bit integer. 8-bit samples are signed in AIFF and unsigned in WAV.',
      'Başlıca fark byte sırası ve başlık alanlarıdır; PCM ayarları aynıysa ses de aynıdır. AIFF FORM ile başlar ve sayılarını big-endian saklar, WAV RIFF ile başlar ve little-endian saklar. Örnekleme hızını AIFF 80 bitlik kayan noktalı sayı, WAV 32 bitlik tamsayı olarak yazar. 8 bitlik örnekler AIFF’te işaretli, WAV’da işaretsizdir.',
    ),
  },
  {
    q: t('What is the difference between AIFF, AIFC and .aif?', 'AIFF, AIFC ve .aif arasındaki fark nedir?'),
    a: t(
      'AIFF holds uncompressed big-endian PCM only; AIFF-C, with the form type AIFC, adds a compression type to the COMM chunk and an FVER chunk. The extension .aif is a short form of .aiff and does not say which of the two is inside, so check the four bytes at offset 8.',
      'AIFF yalnızca sıkıştırılmamış big-endian PCM taşır; form türü AIFC olan AIFF-C ise COMM bloğuna bir sıkıştırma türü ekler ve bir FVER bloğu taşır. .aif uzantısı .aiff’in kısasıdır ve içeride hangisinin olduğunu söylemez; bunun için 8 ofsetindeki dört byte’a bakın.',
    ),
  },
  {
    q: t('What does sowt mean in an AIFF-C file?', 'AIFF-C dosyasındaki sowt ne demektir?'),
    a: t(
      'It means the PCM samples are little-endian. The name is “twos” spelled backwards. Nothing is compressed, and the chunk headers and sizes stay big-endian. The sowt preset on this page has 220 stereo frames of 16 bits stored this way.',
      'PCM örneklerinin little-endian olduğu anlamına gelir. Ad, “twos” sözcüğünün tersten yazılışıdır. Hiçbir şey sıkıştırılmaz; blok başlıkları ve boyutlar big-endian kalır. Bu sayfadaki sowt ön ayarında bu biçimde saklanmış 220 adet 16 bitlik stereo çerçeve var.',
    ),
  },
  {
    q: t('How is the sample rate stored in an AIFF file?', 'AIFF dosyasında örnekleme hızı nasıl saklanır?'),
    a: t(
      'As an 80-bit extended floating-point number in the COMM chunk: 1 sign bit, 15 exponent bits and a 64-bit mantissa. In this page’s sample the ten bytes 40 0B FA 00 00 00 00 00 00 00 mean 1.953125 × 2^12 = 8000 Hz. The field can also hold a fraction, such as 22,254.545455 Hz in the float preset.',
      'COMM bloğunda 80 bitlik genişletilmiş kayan noktalı sayı olarak: 1 işaret biti, 15 üs biti ve 64 bitlik mantis. Bu sayfadaki örnekte 40 0B FA 00 00 00 00 00 00 00 byte’ları 1,953125 × 2^12 = 8000 Hz demektir. Alan kesir de tutabilir; kayan noktalı ön ayarda değer 22.254,545455 Hz’dir.',
    ),
  },
  {
    q: t('What is the maximum size of an AIFF file?', 'Bir AIFF dosyası en fazla ne kadar büyük olabilir?'),
    a: t(
      'Under 4 GiB, because every chunk size is a 32-bit number. The AIFF 1.3 specification declares that number as signed, which stops at 2,147,483,647 bytes, so a file over 2 GiB depends on the reader treating it as unsigned. AIFF has no 64-bit variant like RF64 is for WAV; CAF has 64-bit sizes.',
      '4 GiB’ın altında, çünkü her blok boyutu 32 bitlik bir sayıdır. AIFF 1.3 belirtimi bu sayıyı işaretli tanımlar ve işaretli değer 2.147.483.647 byte’ta biter; bu yüzden 2 GiB’ı aşan bir dosyanın açılması, okuyucunun sayıyı işaretsiz okumasına bağlıdır. WAV için RF64 neyse, AIFF için öyle bir 64 bit türevi yoktur; CAF’ın boyutları ise 64 bittir.',
    ),
  },
  {
    q: t('How do I convert AIFF to WAV without losing quality?', 'AIFF’i kalite kaybı olmadan WAV’a nasıl çeviririm?'),
    a: t(
      'Keep the same sample size, and only the byte order changes. With ffmpeg, name the PCM type for a 24-bit file: ffmpeg -i in.aiff -c:a pcm_s24le out.wav. Without that option ffmpeg writes 16-bit WAV, which drops the low 8 bits of every sample. Renaming the file converts nothing.',
      'Örnek boyutunu koruyun; o zaman yalnızca byte sırası değişir. ffmpeg ile 24 bitlik bir dosyada PCM türünü belirtin: ffmpeg -i in.aiff -c:a pcm_s24le out.wav. Bu seçenek olmadan ffmpeg 16 bitlik WAV yazar ve her örneğin alt 8 bitini atar. Dosyanın adını değiştirmek hiçbir şeyi dönüştürmez.',
    ),
  },
];
