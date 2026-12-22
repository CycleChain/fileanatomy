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
      'Both start with PACK. A Git pack continues with a big-endian version 2 or 3 and an object count, which read as a little-endian directory offset of 0x02000000 or more, far past the end of most files. A Quake PAK has a directory length that is a multiple of 64, and in a complete PAK the directory ends inside the file; when it does not, the PAK was cut short.',
      'İkisi de PACK ile başlar. Git pack ardından big-endian 2 ya da 3 sürümünü ve nesne sayısını taşır; bunlar little-endian dizin ofseti olarak 0x02000000 ya da daha büyük okunur, çoğu dosyanın sonundan çok ötededir. Quake PAK’ta dizin uzunluğu 64’ün katıdır ve eksiksiz bir PAK’ta dizin dosyanın içinde biter; bitmiyorsa PAK yarıda kesilmiştir.',
    ),
  },
  {
    q: t('Where are the PAK files in a Quake or Quake II install?', 'Quake ya da Quake II kurulumunda PAK dosyaları nerede?'),
    a: t(
      'Quake reads them from its id1 folder: pak0.pak holds the shareware episode and pak1.pak the rest of the registered game. Quake II reads them from baseq2, starting with pak0.pak. Mission packs and mods use their own folder next to id1 or baseq2, with their own pak0.pak. Quake II uses the same PACK header and the same 64-byte directory entries as Quake, so one reader opens both.',
      'Quake onları id1 klasöründen okur: pak0.pak shareware bölümünü, pak1.pak ise kayıtlı oyunun geri kalanını tutar. Quake II onları baseq2 klasöründen, pak0.pak’tan başlayarak okur. Görev paketleri ve modlar id1 ya da baseq2’nin yanında, kendi pak0.pak dosyalarıyla kendi klasörlerini kullanır. Quake II, Quake ile aynı PACK başlığını ve aynı 64 byte’lık dizin girdilerini kullanır; bu yüzden tek bir okuyucu ikisini de açar.',
    ),
  },
  {
    q: t('How do I extract files from a Quake PAK?', 'Quake PAK’tan dosyaları nasıl çıkarırım?'),
    a: t(
      'Read the directory offset at byte 4 and the directory length at byte 8, then walk the directory in 64-byte steps. Each entry gives a path, an offset and a size, and the file is exactly that many bytes at that offset. Write those bytes to the path and the file is extracted, because nothing is compressed. Open a PAK here to see every entry with its path, offset and size mapped to its bytes, in your browser.',
      'Byte 4’teki dizin ofsetini ve byte 8’deki dizin uzunluğunu okuyun, ardından dizinde 64 byte’lık adımlarla ilerleyin. Her girdi bir yol, bir ofset ve bir boyut verir; dosya o ofsetteki tam o kadar byte’tır. Hiçbir şey sıkıştırılmadığı için bu byte’ları o yola yazdığınızda dosya çıkarılmış olur. Bir PAK’ı burada açarak her girdiyi yolu, ofseti ve boyutuyla byte’larına eşlenmiş hâlde tarayıcınızda görebilirsiniz.',
    ),
  },
  {
    q: t('Is a Quake III .pk3 file a PAK file?', 'Quake III .pk3 dosyası bir PAK dosyası mı?'),
    a: t(
      'No: a .pk3 is a ZIP archive with another extension, and it starts with 50 4B 03 04 ("PK"), not "PACK". Quake III Arena and later id Tech 3 games use ZIP, so their files can be compressed. Quake and Quake II PAK files are uncompressed and start with 50 41 43 4B ("PACK").',
      'Hayır: .pk3, başka bir uzantıya sahip bir ZIP arşividir ve "PACK" ile değil 50 4B 03 04 ("PK") ile başlar. Quake III Arena ve sonraki id Tech 3 oyunları ZIP kullanır; bu yüzden dosyaları sıkıştırılabilir. Quake ve Quake II PAK dosyaları sıkıştırılmamıştır ve 50 41 43 4B ("PACK") ile başlar.',
    ),
  },
];
