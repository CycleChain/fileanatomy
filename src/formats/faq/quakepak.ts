import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Quake .pak file?', 'Quake .pak dosyası nedir?'),
    a: t(
      'An uncompressed archive of game data from id Software’s Quake and Quake II, such as pak0.pak. It holds models, maps, sounds and scripts under paths like maps/start.bsp, and the engine reads files from the highest-numbered pak first, so a later pak overrides a file in an earlier one.',
      'id Software’ın Quake ve Quake II oyunlarına ait, pak0.pak gibi sıkıştırılmamış bir oyun verisi arşivi. Modelleri, haritaları, sesleri ve betikleri maps/start.bsp gibi yollar altında tutar; motor dosyaları önce en yüksek numaralı pak’tan okur, böylece sonraki bir pak öncekindeki dosyanın yerine geçer.',
    ),
  },
  {
    q: t('How is a PAK file laid out?', 'PAK dosyası nasıl düzenlenir?'),
    a: t(
      'A 12-byte header: the ASCII letters PACK, the directory offset and the directory length, both 32-bit little-endian. The files follow as raw bytes, and the directory holds one 64-byte entry per file: a 56-byte NUL-padded path, the file offset and the file size. In the sample the directory starts at 0x85 and is 192 bytes long, so it lists three files.',
      '12 byte’lık başlık: ASCII PACK harfleri, dizin ofseti ve dizin uzunluğu; ikisi de 32 bit little-endian. Dosyalar ham byte’lar olarak gelir; dizin her dosya için 64 byte’lık bir girdi tutar: NUL ile doldurulmuş 56 byte’lık yol, dosya ofseti ve dosya boyutu. Örnekte dizin 0x85’te başlar ve 192 byte uzunluğundadır; yani üç dosya listeler.',
    ),
  },
  {
    q: t('How many files does a PAK hold?', 'Bir PAK kaç dosya tutar?'),
    a: t(
      'The directory length divided by 64. The format itself has no count field; Quake’s loader caps one pak at 2048 files (MAX_FILES_IN_PACK) and Quake II raises the cap to 4096.',
      'Dizin uzunluğunun 64’e bölümü kadar. Formatın kendisinde sayı alanı yoktur; Quake’in yükleyicisi bir pak’ı 2048 dosyayla sınırlar (MAX_FILES_IN_PACK), Quake II bu sınırı 4096’ya çıkarır.',
    ),
  },
  {
    q: t('Are files in a PAK compressed?', 'PAK içindeki dosyalar sıkıştırılmış mı?'),
    a: t(
      'No. Each file is stored byte for byte with no compression and no checksum, so the engine can seek straight to an entry’s offset and read its size in bytes. Extracting a file is copying that range out of the archive.',
      'Hayır. Her dosya sıkıştırma ve sağlama olmadan byte byte saklanır; motor doğrudan girdinin ofsetine gidip boyutu kadar byte okuyabilir. Bir dosyayı çıkarmak, o aralığı arşivden kopyalamaktır.',
    ),
  },
  {
    q: t('How do I tell a Quake PAK from a Git pack file?', 'Quake PAK’ı bir Git pack dosyasından nasıl ayırırım?'),
    a: t(
      'Both start with PACK. A Git pack continues with a big-endian version 2 or 3 and an object count, which read as a little-endian directory offset of 0x02000000 or more, far past the end of most files. A Quake PAK has a directory length that is a multiple of 64 and a directory that ends inside the file.',
      'İkisi de PACK ile başlar. Git pack ardından big-endian 2 ya da 3 sürümünü ve nesne sayısını taşır; bunlar little-endian dizin ofseti olarak 0x02000000 ya da daha büyük okunur, çoğu dosyanın sonundan çok ötededir. Quake PAK’ta dizin uzunluğu 64’ün katıdır ve dizin dosyanın içinde biter.',
    ),
  },
];
