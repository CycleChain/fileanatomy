import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an .mca file?', '.mca dosyası nedir?'),
    a: t(
      'An .mca file is a Minecraft Java edition region file in the Anvil format. It holds up to 1,024 chunks, a square of 32×32 chunks or 512×512 blocks. The first 8 KiB are two tables: where each chunk is, and when it was last written. After them come the chunks, each compressed on its own and starting on a 4,096-byte boundary.',
      '.mca dosyası, Minecraft Java sürümünün Anvil biçimindeki bölge dosyasıdır. En çok 1.024 chunk, yani 32×32 chunk’lık ya da 512×512 blokluk bir kare tutar. İlk 8 KiB iki tablodur: her chunk’ın yeri ve son yazıldığı an. Ardından chunk’lar gelir; her biri ayrı ayrı sıkıştırılmıştır ve 4.096 byte’lık bir sınırda başlar.',
    ),
  },
  {
    q: t('How do I open an .mca file?', '.mca dosyasını nasıl açarım?'),
    a: t(
      'Minecraft opens it itself when the file is in the region folder of a world. To see what is inside, open it on this page: it lists the chunks with their positions, times, sizes and compression, checks their data and stays in your browser. The blocks are NBT data inside the compressed chunks. To read them, press Open next to a chunk in the Contents tab: it opens as NBT, with every tag. This works for gzip, zlib and uncompressed chunks, not for LZ4 or for data in a .mcc file. The page does not draw the blocks and does not edit the file. For that you need a world editor.',
      'Dosya bir dünyanın region klasöründeyse Minecraft onu kendisi açar. İçinde ne olduğunu görmek için bu sayfada açın: chunk’lar konumları, zamanları, boyutları ve sıkıştırmalarıyla listelenir, verileri denetlenir ve dosya tarayıcınızdan çıkmaz. Bloklar, sıkıştırılmış chunk’ların içindeki NBT verisidir. Onu okumak için İçerik sekmesinde bir chunk’ın yanındaki Aç düğmesine basın: chunk, bütün etiketleriyle NBT olarak açılır. Bu, gzip, zlib ve sıkıştırılmamış chunk’larda çalışır; LZ4’te ve verisi bir .mcc dosyasında olanlarda çalışmaz. Sayfa blokları çizmez ve dosyayı değiştirmez. Bunun için bir dünya düzenleyicisi gerekir.',
    ),
  },
  {
    q: t('Which region file holds a given chunk?', 'Belirli bir chunk hangi bölge dosyasındadır?'),
    a: t(
      'Divide the chunk’s x and z by 32 and round down: chunk 33, -32 is in r.1.-1.mca. For block coordinates, divide by 512. The remainder gives the place inside the file: 33 mod 32 = 1 and -32 mod 32 = 0, so the table index is 1 + 32 × 0 = 1 and the entry is at byte 4 × 1 = 4. This is the first chunk of the sample on this page. Round towards minus infinity, not towards zero, or negative chunks end up in the wrong file.',
      'Chunk’ın x ve z değerini 32’ye bölüp aşağı yuvarlayın: 33, -32 chunk’ı r.1.-1.mca dosyasındadır. Blok koordinatları için 512’ye bölün. Kalan, dosyanın içindeki yeri verir: 33 mod 32 = 1 ve -32 mod 32 = 0; tablodaki sıra 1 + 32 × 0 = 1, girdi de 4 × 1 = 4 ofsetindedir. Bu, bu sayfadaki örneğin ilk chunk’ıdır. Sıfıra doğru değil, eksi sonsuza doğru yuvarlayın; yoksa eksi chunk’lar yanlış dosyaya düşer.',
    ),
  },
  {
    q: t('How is a chunk stored in a region file?', 'Bir chunk bölge dosyasında nasıl saklanır?'),
    a: t(
      'A 4-byte big-endian length comes first, then one compression byte, then the data. The length counts the compression byte but not the padding. Compression 1 is gzip, 2 is zlib, which the game writes by default, 3 is uncompressed, 4 is LZ4 (since snapshot 24w04a) and 127 is a custom algorithm for third-party servers. In the sample, 00 00 00 B3 02 at 0x2000 means 179 bytes: the zlib type byte and 178 bytes of data. They inflate to 221 bytes of NBT.',
      'Önce 4 byte’lık big-endian uzunluk, sonra bir sıkıştırma byte’ı, sonra veri gelir. Uzunluk sıkıştırma byte’ını sayar, dolguyu saymaz. Sıkıştırma 1 gzip, 2 oyunun varsayılan olarak yazdığı zlib, 3 sıkıştırılmamış, 4 LZ4 (24w04a ön sürümünden beri), 127 ise üçüncü taraf sunucular için özel bir algoritmadır. Örnekte 0x2000 konumundaki 00 00 00 B3 02, 179 byte demektir: zlib tür byte’ı ve 178 byte veri. Açılınca 221 byte NBT verir.',
    ),
  },
  {
    q: t('What is the difference between .mca and .mcr?', '.mca ile .mcr arasındaki fark nedir?'),
    a: t(
      'The container is the same: two tables, then chunks in 4,096-byte sectors. What changed is the NBT inside the chunks. McRegion (.mcr) came with Beta 1.3 and stores a chunk as one column of 128 blocks. Anvil (.mca) replaced it in Java edition 1.2.1: it divides a chunk into sections of 16×16×16 blocks and allows more height and more kinds of block. This page reads both.',
      'Dosyanın düzeni aynıdır: iki tablo, sonra 4.096 byte’lık sektörlerde chunk’lar. Değişen, chunk’ların içindeki NBT’dir. McRegion (.mcr) Beta 1.3 ile geldi ve bir chunk’ı 128 blokluk tek bir sütun olarak saklar. Anvil (.mca) Java sürümü 1.2.1’de onun yerini aldı: chunk’ı 16×16×16 blokluk kesitlere böler, daha fazla yüksekliğe ve blok türüne izin verir. Bu sayfa ikisini de okur.',
    ),
  },
  {
    q: t('Does an .mca file have a magic number?', '.mca dosyasının sihirli sayısı var mı?'),
    a: t(
      'No. The file starts with the location entry of its first chunk, and that entry is four zeros when the chunk is missing. It can only be recognised by its tables: this site looks for at least one chunk whose length fits its sectors and whose data starts the way its compression byte says, such as 78 DA after 02. A region file with no chunks at all is 8 KiB of zeros, which proves nothing, so it stays unrecognised.',
      'Hayır. Dosya ilk chunk’ının konum girdisiyle başlar; o chunk yoksa bu girdi dört sıfırdır. Dosya ancak tablolarından tanınır: bu site, uzunluğu sektörlerine sığan ve verisi sıkıştırma byte’ının söylediği gibi başlayan (örneğin 02’den sonra 78 DA) en az bir chunk arar. Hiç chunk’ı olmayan bir bölge dosyası 8 KiB sıfırdır; bu hiçbir şey kanıtlamaz ve dosya tanınmaz.',
    ),
  },
  {
    q: t('What is a .mcc file?', '.mcc dosyası nedir?'),
    a: t(
      'It holds one chunk that is too large for its region file. The sector count in the location table is a single byte, so a chunk can take at most 255 sectors, 1,020 KiB. When the compressed data needs more, the game writes it to c.x.z.mcc. The region file then keeps only the length 1 and the compression byte with 128 added: 130 means zlib in a .mcc file. Copy the .mcc files together with the .mca files.',
      'Bölge dosyasına sığmayan tek bir chunk’ı tutar. Konum tablosundaki sektör sayısı tek byte’tır; bu yüzden bir chunk en çok 255 sektör, yani 1.020 KiB kaplayabilir. Sıkıştırılmış veri bundan büyükse oyun onu c.x.z.mcc dosyasına yazar. Bölge dosyasında yalnızca 1 uzunluğu ve 128 eklenmiş sıkıştırma byte’ı kalır: 130, bir .mcc dosyasındaki zlib demektir. .mcc dosyalarını .mca dosyalarıyla birlikte kopyalayın.',
    ),
  },
  {
    q: t('Where does Minecraft keep its region files?', 'Minecraft bölge dosyalarını nerede tutar?'),
    a: t(
      'In the world folder. In the older layout, the Overworld is in region, the Nether in DIM-1/region and the End in DIM1/region. Since the 26.1 snapshots, each dimension has a folder under dimensions/minecraft, such as dimensions/minecraft/overworld/region. The folders entities and poi next to region hold files of the same layout, for entities and for points of interest. Bedrock edition has no region files: it keeps its chunks in a LevelDB database in the db folder.',
      'Dünya klasöründe. Eski düzende Overworld region, Nether DIM-1/region, End ise DIM1/region klasöründedir. 26.1 ön sürümlerinden beri her boyutun dimensions/minecraft altında bir klasörü vardır; örneğin dimensions/minecraft/overworld/region. region’ın yanındaki entities ve poi klasörleri de aynı düzende dosyalar tutar: biri varlıklar, diğeri ilgi noktaları için. Bedrock sürümünde bölge dosyası yoktur: chunk’larını db klasöründeki bir LevelDB veritabanında tutar.',
    ),
  },
];
