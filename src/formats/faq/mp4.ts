import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an MP4 file?', 'Bir MP4 dosyası nasıl tanınır?'),
    a: t(
      'MP4 has no fixed magic number at offset 0: the first 4 bytes are the size of the first box. The box type at offset 4 is usually "ftyp" (66 74 79 70), followed by a major brand such as "isom", "mp42" or "M4A ".',
      'MP4’ün ofset 0’da sabit bir imzası yoktur: ilk 4 byte, ilk kutunun boyutudur. Ofset 4’teki kutu tipi genellikle "ftyp"dir (66 74 79 70) ve ardından "isom", "mp42" ya da "M4A " gibi bir ana marka gelir.'
    ),
  },
  {
    q: t('What is the structure of an MP4 file?', 'Bir MP4 dosyasının yapısı nasıldır?'),
    a: t(
      'The file is a sequence of boxes (atoms), each with a 32-bit size and a 4-character type, and some boxes contain other boxes. Typically "ftyp" names the brands, "moov" holds the track metadata and sample tables, and "mdat" holds the actual audio and video data.',
      'Dosya, her biri 32 bit boyut ve 4 karakterlik tip taşıyan kutulardan (atom) oluşur; bazı kutular başka kutular içerir. Genellikle "ftyp" markaları bildirir, "moov" iz bilgilerini ve örnek tablolarını tutar, "mdat" ise asıl ses ve görüntü verisini taşır.'
    ),
  },
  {
    q: t('What byte order does MP4 use, and can a box exceed 4 GB?', 'MP4 hangi byte sırasını kullanır, bir kutu 4 GB’ı aşabilir mi?'),
    a: t(
      'All integers are big-endian. A size of 1 means a 64-bit largesize follows the type, which allows boxes over 4 GiB, and a size of 0 means the box runs to the end of the file. Chunk offsets switch from the 32-bit "stco" table to the 64-bit "co64" table for the same reason.',
      'Tüm tamsayılar big-endian’dır. Boyut 1 ise tipten sonra 64 bit largesize gelir ve 4 GiB’den büyük kutulara izin verir; boyut 0 ise kutu dosyanın sonuna kadar sürer. Aynı nedenle chunk ofsetleri 32 bit "stco" tablosu yerine 64 bit "co64" tablosunda tutulabilir.'
    ),
  },
  {
    q: t('Does MP4 have a checksum?', 'MP4’te sağlama var mı?'),
    a: t(
      'No. ISO/IEC 14496-12 defines no checksum for boxes or media data, so corruption is only noticed when sizes, offsets or the codec bitstream stop making sense.',
      'Hayır. ISO/IEC 14496-12 kutular ya da medya verisi için bir sağlama tanımlamaz; bozulma ancak boyutlar, ofsetler ya da kodek bit akışı anlamsızlaşınca fark edilir.'
    ),
  },
  {
    q: t('What is the difference between MP4, MOV and fragmented MP4?', 'MP4, MOV ve fragmented MP4 arasındaki fark nedir?'),
    a: t(
      'MP4 is based on the ISO base media file format, which grew out of Apple’s QuickTime format, so MOV files use the same box structure, usually with the brand "qt  ". Fragmented MP4, used for streaming, keeps a "moov" with empty sample tables and describes the samples of each fragment in "moof"/"traf"/"trun" boxes, each followed by its own "mdat".',
      'MP4, Apple’ın QuickTime biçiminden doğan ISO base media file format’a dayanır; bu yüzden MOV dosyaları da aynı kutu yapısını, genellikle "qt  " markasıyla kullanır. Akış için kullanılan fragmented MP4 ise örnek tabloları boş bir "moov" tutar; her parçanın örneklerini, ardından kendi "mdat" kutusu gelen "moof"/"traf"/"trun" kutularında tanımlar.'
    ),
  },
  {
    q: t('Why will a recorded MP4 not play after a crash?', 'Kayıt sırasında çöken bir MP4 neden oynatılmaz?'),
    a: t(
      'Many recorders write "mdat" first and the "moov" box only when recording stops, so an interrupted file has media data but no index to find the samples. A "moov" at the end also means a player streaming the file must fetch the end before playback can start, which is why "fast start" tools move it before "mdat" and update the chunk offsets.',
      'Birçok kaydedici önce "mdat"ı yazar, "moov" kutusunu ise kayıt bitince ekler; bu yüzden yarıda kalan dosyada medya verisi vardır ama örnekleri bulacak dizin yoktur. Sonda duran "moov" yüzünden dosyayı ağdan oynatan bir oynatıcı, oynatmaya başlamadan önce dosyanın sonunu da indirmek zorunda kalır; "fast start" araçları bu nedenle onu "mdat"ın önüne taşır ve chunk ofsetlerini günceller.'
    ),
  },
  {
    q: t('How are times stored in MP4?', 'MP4’te zamanlar nasıl saklanır?'),
    a: t(
      'Creation and modification times in "mvhd", "tkhd" and "mdhd" count seconds since 1904-01-01 00:00 UTC, 32-bit in version 0 and 64-bit in version 1. Durations in "mvhd" and "tkhd" use the movie timescale from "mvhd", while "mdhd" uses its own media timescale; duration divided by timescale gives seconds.',
      '"mvhd", "tkhd" ve "mdhd" içindeki oluşturma ve değiştirme zamanları 1904-01-01 00:00 UTC’den beri geçen saniyeyi sayar; sürüm 0’da 32 bit, sürüm 1’de 64 bittir. "mvhd" ve "tkhd" içindeki süreler "mvhd"deki film timescale’ini, "mdhd" ise kendi medya timescale’ini kullanır; süreyi timescale’e bölünce saniye elde edilir.'
    ),
  },
  {
    q: t('Can I inspect an MP4 file on this site?', 'Bir MP4 dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes. Open the file here and its box tree, track headers, sample entries and sample tables are mapped in the browser; the file never leaves your device. Fragment boxes and "mdat" are shown as data blocks rather than individual samples, and at most 50 000 boxes up to depth 16 are listed.',
      'Evet. Dosyayı burada açın; kutu ağacı, iz başlıkları, örnek kayıtları (sample entry) ve örnek tabloları tarayıcıda eşlenir, dosya cihazınızdan çıkmaz. Fragment kutuları ve "mdat" tek tek örnekler yerine veri blokları olarak gösterilir; en çok 50 000 kutu ve 16 düzey derinlik listelenir.'
    ),
  },
];
