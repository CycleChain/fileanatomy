import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ISO image from its bytes?', 'Bir ISO kalıbını byte’larından nasıl tanırım?'),
    a: t(
      'Not at the start: the first 32 KiB is the system area and is often all zeros. At offset 32769 (0x8001), inside sector 16, the text "CD001" marks the first volume descriptor.',
      'Başta değil: ilk 32 KiB sistem alanıdır ve çoğunlukla tamamen sıfırdır. 16. sektörün içinde, 32769 (0x8001) konumunda, "CD001" metni ilk birim tanımlayıcısını işaretler.',
    ),
  },
  {
    q: t('Why does ISO 9660 store every number twice?', 'ISO 9660 neden her sayıyı iki kez saklar?'),
    a: t(
      'So any computer can read the disc without byte swapping: 32-bit values are written little-endian and then big-endian, and the path table exists in an L (little-endian) and an M (big-endian) copy.',
      'Her bilgisayar diski byte çevirmeden okuyabilsin diye: 32 bitlik değerler önce little-endian, sonra big-endian yazılır; yol tablosunun da bir L (little-endian) ve bir M (big-endian) kopyası vardır.',
    ),
  },
  {
    q: t('What are Joliet and Rock Ridge?', 'Joliet ve Rock Ridge nedir?'),
    a: t(
      'Extensions for names the base standard cannot hold (8.3 upper case, ;1 versions). Joliet adds a supplementary volume descriptor with a second directory tree in UCS-2 names for Windows. Rock Ridge adds SUSP entries to each directory record with POSIX modes, long names and times for Unix.',
      'Temel standardın tutamadığı adlar (8.3 büyük harf, ;1 sürümleri) için uzantılar. Joliet, Windows için UCS-2 adlı ikinci bir dizin ağacı içeren ek birim tanımlayıcısı ekler. Rock Ridge her dizin kaydına Unix için POSIX kipleri, uzun adlar ve zamanlar taşıyan SUSP kayıtları ekler.',
    ),
  },
  {
    q: t('How does a bootable ISO work?', 'Önyüklenebilir ISO nasıl çalışır?'),
    a: t(
      'A boot record descriptor with the "EL TORITO SPECIFICATION" identifier points at a boot catalog, which lists boot images for BIOS or UEFI. Hybrid images also put an MBR in the system area so the same file boots from a USB stick.',
      '"EL TORITO SPECIFICATION" tanımlayıcılı bir önyükleme kaydı tanımlayıcısı, BIOS ya da UEFI için önyükleme kalıplarını listeleyen bir önyükleme kataloğunu gösterir. Hibrit kalıplar sistem alanına bir MBR de koyar; böylece aynı dosya USB bellekten de önyüklenir.',
    ),
  },
  {
    q: t('Where are the files in an ISO image?', 'ISO kalıbında dosyalar nerede?'),
    a: t(
      'Each directory record holds the file’s extent, its first sector, and its length. File data starts on a sector boundary and is contiguous, so a file can be read without any allocation table.',
      'Her dizin kaydı dosyanın kapsamını, yani ilk sektörünü ve uzunluğunu taşır. Dosya verisi bir sektör sınırında başlar ve bitişiktir; böylece bir dosya hiçbir ayırma tablosu olmadan okunabilir.',
    ),
  },
];
