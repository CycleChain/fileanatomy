import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an ISO image from its bytes?', 'Bir ISO kalıbını byte’larından nasıl tanırım?'),
    a: t(
      'Not at the start: the first 32 KiB is the system area and is often all zeros. At offset 32769 (0x8001), inside sector 16, the text "CD001" marks the first volume descriptor. If "BEA01" stands there instead, the image holds UDF without ISO 9660.',
      'Başta değil: ilk 32 KiB sistem alanıdır ve çoğunlukla tamamen sıfırdır. 16. sektörün içinde, 32769 (0x8001) konumunda, "CD001" metni ilk birim tanımlayıcısını işaretler. Orada "BEA01" varsa kalıp ISO 9660 olmadan UDF taşır.',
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
      'A boot record descriptor with the "EL TORITO SPECIFICATION" identifier points at a boot catalog, which lists boot images for BIOS or UEFI. An image need not be a file in the directory tree; this site then shows it as a boot image. Hybrid images also put an MBR in the system area so the same file boots from a USB stick.',
      '"EL TORITO SPECIFICATION" tanımlayıcılı bir önyükleme kaydı tanımlayıcısı, BIOS ya da UEFI için önyükleme kalıplarını listeleyen bir önyükleme kataloğunu gösterir. Bir kalıbın dizin ağacında dosya olarak bulunması gerekmez; bu site onu o zaman önyükleme kalıbı olarak gösterir. Hibrit kalıplar sistem alanına bir MBR de koyar; böylece aynı dosya USB bellekten de önyüklenir.',
    ),
  },
  {
    q: t('Where are the files in an ISO image?', 'ISO kalıbında dosyalar nerede?'),
    a: t(
      'Each directory record holds the file’s extent, its first sector, and its length. File data starts on a sector boundary and an extent is contiguous, so a file can be read without any allocation table. A file larger than one extent has several records in a row; flag bit 7 (0x80) is set on all but the last.',
      'Her dizin kaydı dosyanın kapsamını, yani ilk sektörünü ve uzunluğunu taşır. Dosya verisi bir sektör sınırında başlar ve bir kapsam bitişiktir; böylece bir dosya hiçbir ayırma tablosu olmadan okunabilir. Tek kapsama sığmayan bir dosyanın art arda birkaç kaydı olur; sonuncusu dışında hepsinde 7. bayrak biti (0x80) doludur.',
    ),
  },
  {
    q: t('What is the ISO 9660 format?', 'ISO 9660 formatı nedir?'),
    a: t(
      'ISO 9660 is the file system standard for CD-ROMs, published in 1988 and technically equivalent to ECMA-119, and it is the layout inside most .iso files. The disc is split into 2048-byte logical sectors. Sectors 0 to 15 (the first 32 KiB) are a system area the standard leaves free. Volume descriptors start at sector 16 and run until a terminator descriptor of type 255. In the sample, sector 16 is the primary descriptor, sector 17 a Joliet supplementary descriptor and sector 18 the terminator.',
      'ISO 9660, CD-ROM’lar için 1988’de yayımlanan ve teknik olarak ECMA-119’un eşdeğeri olan dosya sistemi standardıdır; çoğu .iso dosyasının içindeki düzen budur. Disk 2048 byte’lık mantıksal sektörlere bölünür. 0 ile 15 arasındaki sektörler (ilk 32 KiB), standardın boş bıraktığı sistem alanıdır. Birim tanımlayıcıları 16. sektörde başlar ve 255 türündeki bir sonlandırıcı tanımlayıcıya kadar sürer. Örnekte 16. sektör birincil tanımlayıcı, 17. sektör Joliet ek tanımlayıcısı, 18. sektör de sonlandırıcıdır.',
    ),
  },
  {
    q: t('What is in the Primary Volume Descriptor?', 'Birincil Birim Tanımlayıcısında ne var?'),
    a: t(
      'The Primary Volume Descriptor sits at offset 0x8000 (sector 16) and starts with the type byte 01, the text "CD001" and the version byte 01. At +40 comes the 32-byte volume identifier, which the standard pads with spaces. At +80 the volume space size gives the total sector count, and at +128 the logical block size is almost always 2048. At +156 a 34-byte directory record points to the root directory. In the sample the volume is "FILEANATOMY", padded with zero bytes instead of spaces, and spans 29 sectors, 59,392 bytes.',
      'Birincil Birim Tanımlayıcısı 0x8000 konumunda (16. sektör) durur ve 01 tür byte’ı, "CD001" metni ve 01 sürüm byte’ıyla başlar. +40’ta, standardın boşluklarla doldurduğu 32 byte’lık birim tanımlayıcısı gelir. +80’deki birim alanı boyutu toplam sektör sayısını verir; +128’deki mantıksal blok boyutu neredeyse her zaman 2048’dir. +156’daki 34 byte’lık dizin kaydı kök dizini gösterir. Örnekte birim, boşluk yerine sıfır byte’larla doldurulmuş "FILEANATOMY" adını taşır ve 29 sektör, yani 59.392 byte kaplar.',
    ),
  },
  {
    q: t('What are the ISO 9660 interchange levels?', 'ISO 9660 değişim seviyeleri nelerdir?'),
    a: t(
      'They limit file names and file layout so that any system can read the disc. Level 1 allows 8.3 names of upper-case letters, digits and underscores, and each file must be one contiguous extent. Level 2 allows file names of up to 30 characters for the name and extension together. Level 3 lets a file be split into several extents. On every level the directory tree may be at most 8 levels deep, and one extent has a 32-bit length, so it stays under 4 GiB.',
      'Diski her sistem okuyabilsin diye dosya adlarını ve dosya düzenini sınırlarlar. Seviye 1, büyük harf, rakam ve alt çizgiden oluşan 8.3 adlara izin verir; her dosya tek bir bitişik kapsam olmalıdır. Seviye 2, ad ve uzantı toplamı 30 karaktere kadar olan dosya adlarına izin verir. Seviye 3, bir dosyanın birkaç kapsama bölünmesine izin verir. Her seviyede dizin ağacı en çok 8 seviye derin olabilir; bir kapsamın uzunluğu 32 bittir, bu yüzden 4 GiB’ın altında kalır.',
    ),
  },
  {
    q: t('Can an .iso file contain UDF instead of ISO 9660?', 'Bir .iso dosyası ISO 9660 yerine UDF içerebilir mi?'),
    a: t(
      'Yes. The extension only says disc image. Images of Blu-ray discs, for example, usually hold only UDF, and this site opens them on the UDF page. A UDF bridge disc has both: ISO 9660 descriptors from sector 16, then BEA01, NSR02 or NSR03 and TEA01, and a second set of structures that lead to the same files. This site shows such a disc as ISO 9660 and names the UDF structures without reading them.',
      'Evet. Uzantı yalnızca disk kalıbı demektir. Örneğin Blu-ray disklerin kalıpları genellikle yalnızca UDF taşır; bu site onları UDF sayfasında açar. UDF köprü diskinde (bridge) ikisi birden vardır: 16. sektörden başlayan ISO 9660 tanımlayıcıları, sonra BEA01, NSR02 ya da NSR03 ve TEA01, bir de aynı dosyalara götüren ikinci bir yapı kümesi. Bu site böyle bir diski ISO 9660 olarak gösterir, UDF yapılarını da okumadan adlandırır.',
    ),
  },
  {
    q: t('How do I open one file from an ISO without mounting it?', 'Bir ISO’daki tek bir dosyayı kalıbı bağlamadan nasıl açarım?'),
    a: t(
      'Open the image on this page, go to the Contents tab and press Open next to the file. The page shows that file with its own fields, and the button that starts with “← Back to” returns to the image. An archive on the disc opens the same way, one level at a time. The image stays in your browser and may be up to 512 MB. Interleaved files, whose data is stored in pieces, do not open.',
      'Kalıbı bu sayfada açın, İçerik sekmesine geçin ve dosyanın yanındaki Aç düğmesine basın. Sayfa o dosyayı kendi alanlarıyla gösterir; “dosyasına dön” yazan düğme kalıba geri götürür. Diskteki bir arşiv de aynı biçimde, adım adım açılır. Kalıp tarayıcınızdan çıkmaz ve en çok 512 MB olabilir. Verisi parçalar hâlinde saklanan (interleaved) dosyalar açılmaz.',
    ),
  },
];
