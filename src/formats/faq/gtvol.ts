import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Gran Turismo .VOL file?', 'Gran Turismo .VOL dosyası nedir?'),
    a: t(
      'It is GTFS (Gran Turismo File System), the single big volume, GT2.VOL, that Gran Turismo 2 on the original PlayStation keeps its game data in. It is a plain container: a header, a table of offsets, a directory of named entries and the files themselves, each starting on a 2048-byte block, the data sector size of a CD-ROM. Gran Turismo 3 and later use other volume layouts.',
      'İlk PlayStation’daki Gran Turismo 2’nin oyun verisini tuttuğu GT2.VOL adlı tek büyük birimin biçimi olan GTFS’dir (Gran Turismo File System). Düz bir kapsayıcıdır: başlık, ofset tablosu, adlandırılmış girdilerden oluşan bir dizin ve her biri 2048 byte’lık bir bloğun, yani CD-ROM veri sektörü boyutunun başında başlayan dosyaların kendisi. Gran Turismo 3 ve sonrası başka birim yapıları kullanır.',
    ),
  },
  {
    q: t('How do I recognise a GTFS volume from its bytes?', 'Bir GTFS birimini byte’larından nasıl tanırım?'),
    a: t(
      'The file starts with the ASCII text "GTFS" followed by four zero bytes (47 54 46 53 00 00 00 00). Bytes 8 and 10 are the 16-bit little-endian offset and entry counts, bytes 12-15 are zero, and the offset table starts at byte 16. In the sample there are 5 offsets and 3 entries.',
      'Dosya ASCII "GTFS" metni ve ardından dört sıfır byte ile başlar (47 54 46 53 00 00 00 00). 8. ve 10. byte’lar 16 bitlik little-endian ofset ve girdi sayılarıdır, 12-15. byte’lar sıfırdır ve ofset tablosu 16. byte’ta başlar. Örnekte 5 ofset ve 3 girdi vardır.',
    ),
  },
  {
    q: t('Why does every offset look slightly off from a 2048-byte boundary?', 'Neden her ofset 2048 byte sınırından biraz sapmış görünür?'),
    a: t(
      'Only bits 11-31 of each 32-bit offset are the block address; you clear the low 11 bits (AND 0xFFFFF800) to get it. The low 11 bits are the padding after the data, so the size is the next offset with its low bits cleared minus this offset as stored. In the sample, readme.txt has the stored offset 0x17BD and the next one is 0x1FC0, so the file starts at 0x1000 and is 0x1800 − 0x17BD = 67 bytes long.',
      'Her 32 bitlik ofsetin yalnızca 11-31. bitleri blok adresidir; adresi almak için alt 11 bit temizlenir (AND 0xFFFFF800). Alt 11 bit verinin ardından gelen dolgudur; boyut, alt bitleri temizlenmiş bir sonraki ofsetten bu ofsetin saklanan hâli çıkarılarak bulunur. Örnekte readme.txt’nin saklanan ofseti 0x17BD, bir sonraki 0x1FC0’dır; dosya 0x1000’de başlar ve 0x1800 − 0x17BD = 67 byte uzunluğundadır.',
    ),
  },
  {
    q: t('What is in a directory entry?', 'Bir dizin girdisinde ne var?'),
    a: t(
      'Each entry is 32 bytes: a 32-bit timestamp, a 16-bit index into the offset table, a flags byte and a 25-byte name padded with zero bytes. Flag bit 0 marks a directory and bit 7 the last entry of a listing; the other bits are not documented. The directory itself sits where offset 1 points.',
      'Her girdi 32 byte’tır: 32 bitlik zaman damgası, ofset tablosuna 16 bitlik dizin, bir bayrak byte’ı ve sıfır byte’larla doldurulmuş 25 byte’lık ad. Bayrağın 0. biti dizini, 7. biti bir listenin son girdisini işaretler; diğer bitler belgelenmemiştir. Dizinin kendisi 1 numaralı ofsetin gösterdiği yerdedir.',
    ),
  },
  {
    q: t('Are the files inside a .VOL compressed?', '.VOL içindeki dosyalar sıkıştırılmış mı?'),
    a: t(
      'The volume does not compress anything itself: an entry points to a range of bytes and that range is the stored file. Many files inside the real game volumes are compressed by the game with their own formats, which the volume layout does not describe.',
      'Birim kendi başına hiçbir şeyi sıkıştırmaz: bir girdi bir byte aralığını gösterir ve o aralık saklanan dosyadır. Gerçek oyun birimlerindeki birçok dosya oyun tarafından kendi biçimleriyle sıkıştırılır; birim yapısı bunları tanımlamaz.',
    ),
  },
];
