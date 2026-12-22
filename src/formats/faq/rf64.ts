import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an RF64 file?', 'RF64 dosyası nedir?'),
    a: t(
      'RF64 is a WAV file with 64-bit sizes, made for recordings over 4 GiB. It starts with RF64 instead of RIFF, and its first chunk, ds64, holds the real sizes. The other chunks, such as fmt and data, are those of WAV. EBU Tech 3306 describes it.',
      'RF64, 4 GiB’ı aşan kayıtlar için 64 bit boyutlar kullanan bir WAV dosyasıdır. RIFF yerine RF64 ile başlar ve ilk bloğu olan ds64 gerçek boyutları tutar. fmt ve data gibi öteki bloklar WAV’dakilerdir. EBU Tech 3306 belgesinde tanımlanır.',
    ),
  },
  {
    q: t('What is the difference between RF64 and BW64?', 'RF64 ile BW64 arasındaki fark nedir?'),
    a: t(
      'The layout is almost the same; the first four bytes and the purpose differ. BW64 comes from ITU-R BS.2088, which defines the chna and axml chunks that describe the tracks with the Audio Definition Model (ADM). In ds64, RF64 keeps the sample count in the third 64-bit field, while BW64 writes 0 there and readers ignore it.',
      'Düzen neredeyse aynıdır; ilk dört byte ve amaç farklıdır. BW64, ITU-R BS.2088’den gelir; bu belge izleri Audio Definition Model (ADM) ile anlatan chna ve axml bloklarını tanımlar. RF64, ds64’ün üçüncü 64 bitlik alanında örnek sayısını tutar; BW64 oraya 0 yazar ve okuyucular bu değeri yok sayar.',
    ),
  },
  {
    q: t('How do I tell RF64 from a normal WAV file?', 'RF64’ü normal bir WAV dosyasından nasıl ayırırım?'),
    a: t(
      'Read the first four bytes, because the extension is often .wav for both. A normal WAV has 52 49 46 46 (“RIFF”); the large variants have 52 46 36 34 (“RF64”) or 42 57 36 34 (“BW64”). All three have “WAVE” at offset 8, and RF64 and BW64 then have “ds64” at offset 12.',
      'İlk dört byte’ı okuyun, çünkü ikisinin de uzantısı çoğu zaman .wav’dır. Normal WAV’da 52 49 46 46 (“RIFF”), büyük dosya türevlerinde 52 46 36 34 (“RF64”) ya da 42 57 36 34 (“BW64”) bulunur. Üçünde de 8 ofsetinde “WAVE” vardır; RF64 ve BW64’te ardından 12 ofsetinde “ds64” gelir.',
    ),
  },
  {
    q: t('Why is the size field FF FF FF FF in an RF64 file?', 'RF64 dosyasında boyut alanı neden FF FF FF FF?'),
    a: t(
      'It tells the reader to take the real size from the ds64 chunk. In this page’s sample the 32-bit sizes of RF64 and data are both FFFFFFFF, and ds64 gives 1,526 and 800 bytes. A 32-bit size with any other value is used as it is.',
      'Okuyucuya gerçek boyutu ds64 bloğundan almasını söyler. Bu sayfadaki örnekte hem RF64’ün hem data’nın 32 bit boyutu FFFFFFFF’tir; ds64 ise 1.526 ve 800 byte değerlerini verir. Başka bir değer taşıyan 32 bit boyut olduğu gibi kullanılır.',
    ),
  },
  {
    q: t('What is the maximum size of an RF64 file?', 'Bir RF64 dosyası en fazla ne kadar büyük olabilir?'),
    a: t(
      'The sizes are 64-bit, so the file system and the program set the limit in practice, not the format. As a comparison, a plain WAV at 48 kHz, stereo and 24 bits reaches 4 GiB after about 4 hours and 8 minutes.',
      'Boyutlar 64 bittir; bu yüzden pratikte sınırı format değil, dosya sistemi ve program koyar. Karşılaştırmak için: 48 kHz, stereo, 24 bit düz bir WAV yaklaşık 4 saat 8 dakikada 4 GiB’a ulaşır.',
    ),
  },
  {
    q: t('How does a recorder switch from WAV to RF64 while recording?', 'Bir kaydedici kayıt sırasında WAV’dan RF64’e nasıl geçer?'),
    a: t(
      'It reserves space in advance. The file starts as RIFF with a JUNK chunk of at least 28 bytes as the first chunk. If the recording passes 4 GiB, the program renames JUNK to ds64, writes the 64-bit sizes there, sets the 32-bit sizes to FFFFFFFF and changes RIFF to RF64 or BW64. The audio does not move.',
      'Yeri önceden ayırır. Dosya, ilk bloğu en az 28 byte’lık bir JUNK olan RIFF olarak başlar. Kayıt 4 GiB’ı aşarsa program JUNK’ın adını ds64 yapar, 64 bit boyutları oraya yazar, 32 bit boyutları FFFFFFFF yapar ve RIFF’i RF64 ya da BW64 ile değiştirir. Ses yerinden oynamaz.',
    ),
  },
  {
    q: t('How do I open an RF64 file or convert it to WAV?', 'RF64 dosyasını nasıl açar ya da WAV’a çeviririm?'),
    a: t(
      'Use a program that knows RF64; ffmpeg and macOS’s afinfo read this page’s samples. If the audio is under 4 GiB, ffmpeg -i in.wav -c copy out.wav writes a plain RIFF file with the same samples. A longer recording has to be split first or stay RF64. A reader that only knows RIFF rejects the file at the first four bytes.',
      'RF64’ü tanıyan bir program kullanın; ffmpeg ve macOS’un afinfo komutu bu sayfadaki örnekleri okur. Ses 4 GiB’ın altındaysa ffmpeg -i in.wav -c copy out.wav aynı örneklerle düz bir RIFF dosyası yazar. Daha uzun bir kaydın önce bölünmesi ya da RF64 kalması gerekir. Yalnızca RIFF bilen bir okuyucu dosyayı ilk dört byte’ta reddeder.',
    ),
  },
  {
    q: t('Can I open a recording over 4 GiB on this page?', '4 GiB’ı aşan bir kaydı bu sayfada açabilir miyim?'),
    a: t(
      'No. The page opens files up to 512 MB, because the whole file is read in your browser. Smaller RF64 and BW64 files open in full: ds64, bext, fmt, chna, axml and data are mapped field by field, and nothing is uploaded.',
      'Hayır. Sayfa 512 MB’a kadar dosya açar, çünkü dosyanın tamamı tarayıcınızda okunur. Daha küçük RF64 ve BW64 dosyaları eksiksiz açılır: ds64, bext, fmt, chna, axml ve data alan alan gösterilir ve hiçbir şey yüklenmez.',
    ),
  },
];
