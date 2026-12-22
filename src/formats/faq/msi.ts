import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an MSI file from its bytes?', 'Bir MSI dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with D0 CF 11 E0 A1 B1 1A E1, the Compound File Binary signature it shares with old .doc and .xls files. What makes it an MSI is the root directory entry’s CLSID, {000C1084-0000-0000-C000-000000000046}.',
      'Eski .doc ve .xls dosyalarıyla paylaştığı Compound File Binary imzası D0 CF 11 E0 A1 B1 1A E1 ile başlar. Onu MSI yapan, kök dizin kaydının CLSID’si olan {000C1084-0000-0000-C000-000000000046} değeridir.',
    ),
  },
  {
    q: t('What is a Compound File Binary?', 'Compound File Binary nedir?'),
    a: t(
      'A small file system inside one file: fixed-size sectors, a FAT that chains them, a directory of storages (folders) and streams (files), and a mini stream with 64-byte mini sectors for streams under 4096 bytes.',
      'Tek bir dosyanın içindeki küçük bir dosya sistemi: sabit boyutlu sektörler, onları zincirleyen bir FAT, depolamalardan (klasörler) ve akışlardan (dosyalar) oluşan bir dizin ve 4096 byte’ın altındaki akışlar için 64 byte’lık mini sektörlü bir mini akış.',
    ),
  },
  {
    q: t('Why do MSI stream names look like Chinese characters?', 'MSI akış adları neden Çince karakterlere benziyor?'),
    a: t(
      'CFB names are limited to 31 UTF-16 characters, so Windows Installer packs two characters of a table name into one code unit between U+3800 and U+47FF, and marks tables with U+4840. Decoded, they read !_StringPool, !_Tables, !Property and so on.',
      'CFB adları 31 UTF-16 karakterle sınırlıdır; bu yüzden Windows Installer bir tablo adının iki karakterini U+3800 ile U+47FF arasındaki tek bir kod birimine paketler ve tabloları U+4840 ile işaretler. Çözüldüklerinde !_StringPool, !_Tables, !Property gibi okunurlar.',
    ),
  },
  {
    q: t('Where are the strings of an MSI database?', 'Bir MSI veritabanının dizeleri nerede?'),
    a: t(
      'Every distinct string is stored once: _StringPool holds the code page and a length and reference count per string, _StringData holds the characters back to back, in that code page. Table cells refer to strings by their index in the pool.',
      'Her farklı dize bir kez saklanır: _StringPool kod sayfasını ve her dize için uzunluk ile başvuru sayısını, _StringData da karakterleri o kod sayfasıyla art arda tutar. Tablo hücreleri dizelere havuzdaki dizinleriyle başvurur.',
    ),
  },
  {
    q: t('Where are the files an MSI installs?', 'MSI’ın kurduğu dosyalar nerede?'),
    a: t(
      'Usually in cabinet (.cab) files, either embedded as streams named in the Media table or next to the .msi. The File, Component and Directory tables say where each file goes. On this page the Contents tab lists the streams and Open shows the bytes of one, but the files inside a cabinet are not unpacked.',
      'Genellikle Media tablosunda adı geçen akışlar olarak gömülü ya da .msi’ın yanında duran kabin (.cab) dosyalarında. File, Component ve Directory tabloları her dosyanın nereye gideceğini söyler. Bu sayfada İçerik sekmesi akışları listeler, Aç düğmesi birinin byte’larını gösterir; kabin dosyasının içindekiler ise açılmaz.',
    ),
  },
];
