import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is UDF?', 'UDF nedir?'),
    a: t(
      'UDF, the Universal Disk Format, is the file system of DVDs, Blu-ray discs and many rewritable discs. It is a set of rules on top of the standard ECMA-167 (ISO/IEC 13346), written by the Optical Storage Technology Association. A disc image with this file system usually has the extension .iso, .img or .udf. Unlike ISO 9660, it was made for writing as well as reading: it has a map of free space and can hold files larger than 4 GiB.',
      'UDF (Universal Disk Format), DVD’lerin, Blu-ray disklerin ve birçok yeniden yazılabilir diskin dosya sistemidir. Optical Storage Technology Association’ın ECMA-167 (ISO/IEC 13346) standardının üzerine yazdığı kurallardan oluşur. Bu dosya sistemini taşıyan bir disk kalıbının uzantısı genellikle .iso, .img ya da .udf olur. ISO 9660’tan farklı olarak okumanın yanında yazma için de tasarlandı: boş alanın eşlemini tutar ve 4 GiB’tan büyük dosyaları saklayabilir.',
    ),
  },
  {
    q: t('What is the difference between UDF and ISO 9660?', 'UDF ile ISO 9660 arasındaki fark nedir?'),
    a: t(
      'ISO 9660 is a read-only layout for CD-ROMs: a directory record gives the first sector and the length of a file, and one extent stays under 4 GiB. UDF puts a file entry between the directory and the data. The entry has a 64-bit size, times, permissions and a list of extents, so a file can grow, move and have holes. Names are Unicode, up to 254 characters of 8 bits or 127 of 16 bits. A disc that has both file systems is called a UDF bridge disc.',
      'ISO 9660, CD-ROM’lar için salt okunur bir düzendir: dizin kaydı dosyanın ilk sektörünü ve uzunluğunu verir, tek bir kapsam da 4 GiB’ın altında kalır. UDF, dizinle veri arasına bir dosya kaydı koyar. Bu kayıtta 64 bit boyut, zamanlar, izinler ve bir kapsam listesi vardır; böylece dosya büyüyebilir, taşınabilir ve boşluk içerebilir. Adlar Unicode’dur; 8 bitlik en çok 254 ya da 16 bitlik en çok 127 karakter alır. İki dosya sistemini birlikte taşıyan diske UDF köprü diski (bridge) denir.',
    ),
  },
  {
    q: t('How do I open a UDF image?', 'UDF kalıbını nasıl açarım?'),
    a: t(
      'Current versions of Windows, macOS and Linux can read UDF, so they can usually mount the image like any other .iso file. If the system refuses it, open it on this page: the Contents tab lists the files with their sizes, its Open button shows a file without mounting the image, and the byte map shows which descriptor is damaged. The image stays in your browser, and files up to 512 MB can be opened.',
      'Windows, macOS ve Linux’un güncel sürümleri UDF okuyabilir; bu yüzden kalıbı genellikle başka bir .iso dosyası gibi bağlayabilirler. Sistem kabul etmezse kalıbı bu sayfada açın: İçerik sekmesi dosyaları boyutlarıyla listeler, Aç düğmesi bir dosyayı kalıbı bağlamadan gösterir, byte haritası da hangi tanımlayıcının bozuk olduğunu gösterir. Kalıp tarayıcınızdan çıkmaz; 512 MB’a kadar dosyalar açılabilir.',
    ),
  },
  {
    q: t('How do I recognise a UDF image from its bytes?', 'UDF kalıbını byte’larından nasıl tanırım?'),
    a: t(
      'Look at offset 32769 (0x8001). BEA01 there, followed by NSR02 or NSR03 in one of the next descriptors, means UDF. CD001 there means ISO 9660, and such a disc may still hold UDF behind it. The second check is sector 256, which must start with an anchor: the tag 02 00, a checksum, a CRC and the number 256. That is offset 0x80000 with 2048-byte sectors and 0x20000 with 512-byte sectors.',
      '32769 (0x8001) ofsetine bakın. Orada BEA01, sonraki tanımlayıcılardan birinde de NSR02 ya da NSR03 varsa bu UDF’dir. Orada CD001 varsa ISO 9660’tır; böyle bir disk arkasında UDF de taşıyabilir. İkinci denetim 256. sektördür: bir çapayla, yani 02 00 etiketi, bir sağlama, bir CRC ve 256 sayısıyla başlamalıdır. Bu yer 2048 byte’lık sektörlerle 0x80000, 512 byte’lık sektörlerle 0x20000 ofsetidir.',
    ),
  },
  {
    q: t('What do BEA01, NSR02, NSR03 and TEA01 mean?', 'BEA01, NSR02, NSR03 ve TEA01 ne demek?'),
    a: t(
      'They are the volume recognition sequence of ECMA-167, which starts at byte 32768. BEA01 opens the area and TEA01 closes it. NSR02 or NSR03 between them says that an ECMA-167 file system is on the disc: NSR02 for the second edition, used by UDF 1.02 and 1.50, and NSR03 for the third, used from UDF 2.00 on. They hold no address. The way into the volume is the anchor in sector 256.',
      'Bunlar, 32768. byte ofsetinde başlayan ECMA-167 birim tanıma dizisidir. BEA01 alanı açar, TEA01 kapatır. Aralarındaki NSR02 ya da NSR03, diskte bir ECMA-167 dosya sistemi olduğunu söyler: NSR02, UDF 1.02 ve 1.50’nin kullandığı ikinci baskı; NSR03, UDF 2.00’dan itibaren kullanılan üçüncü baskı içindir. İçlerinde adres yoktur. Birime giriş, 256. sektördeki çapadır.',
    ),
  },
  {
    q: t('Which UDF version do DVD and Blu-ray discs use?', 'DVD ve Blu-ray diskler hangi UDF sürümünü kullanır?'),
    a: t(
      'DVD-Video uses UDF 1.02, and players expect exactly that revision. Blu-ray uses 2.50 and 2.60. The revisions between them added layouts for other media: 1.50 the virtual allocation table for discs that are written once and the sparing table for rewritable discs that wear out, 2.00 named streams, and 2.50 the metadata partition. The revision is in the domain identifier of the logical volume descriptor: 01 02 is 2.01.',
      'DVD-Video UDF 1.02 kullanır ve oynatıcılar tam olarak bu sürümü bekler. Blu-ray 2.50 ve 2.60 kullanır. Aradaki sürümler başka ortamlar için düzenler ekledi: 1.50, bir kez yazılan diskler için sanal ayırma tablosunu ve yıpranan yeniden yazılabilir diskler için yedekleme tablosunu; 2.00, adlı akışları; 2.50, meta veri bölümünü getirdi. Sürüm, mantıksal birim tanımlayıcısının alan (domain) kimliğindedir: 01 02, 2.01 demektir.',
    ),
  },
  {
    q: t('Why does a UDF image say that its anchor is missing?', 'UDF kalıbında çapa neden eksik görünür?'),
    a: t(
      'Usually because the image was cut. UDF asks for an anchor in at least two of three places: sector 256, the last sector N, and sector N - 256. A copy that stopped early keeps the first and loses the other. This page then reports a missing closing record when everything else is there, and a broken file when data is gone too. A disc that is still open for writing may have only one anchor, and that is allowed.',
      'Genellikle kalıp kesildiği için. UDF şu üç yerin en az ikisinde çapa ister: 256. sektör, son sektör N ve N - 256. sektör. Erken duran bir kopyalama ilkini korur, diğerini kaybeder. Bu sayfa, geri kalan her şey yerindeyse kapanış kaydının eksik olduğunu, veri de gitmişse dosyanın bozuk olduğunu bildirir. Yazmaya hâlâ açık bir diskte tek çapa olabilir; buna izin vardır.',
    ),
  },
];
