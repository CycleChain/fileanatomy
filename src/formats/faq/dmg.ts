import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a .dmg file from its bytes?', 'Bir .dmg dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Look at the end, not the start: the last 512 bytes are the "koly" trailer, starting with the text koly and the version 4. The start is compressed data, so it has no fixed signature.',
      'Başa değil sona bakın: son 512 byte "koly" kapanışıdır; koly metni ve sürüm 4 ile başlar. Başlangıç sıkıştırılmış veridir, bu yüzden sabit bir imzası yoktur.',
    ),
  },
  {
    q: t('How is a compressed disk image laid out?', 'Sıkıştırılmış bir disk kalıbı nasıl düzenlenir?'),
    a: t(
      'The disk is cut into runs of 512-byte sectors, and each run is stored as a chunk: zlib (UDZO), bzip2 (UDBZ), LZFSE (ULFO), LZMA (ULMO), raw, or just a note that the sectors are zero or free. Chunk tables, one per partition, say which sectors each chunk expands to.',
      'Disk 512 byte’lık sektör dizilerine bölünür ve her dizi bir parça olarak saklanır: zlib (UDZO), bzip2 (UDBZ), LZFSE (ULFO), LZMA (ULMO), ham ya da yalnızca sektörlerin sıfır veya boş olduğunu belirten bir not. Her bölüm için bir tane olan parça tabloları, her parçanın hangi sektörlere açıldığını söyler.',
    ),
  },
  {
    q: t('Why is there XML inside a .dmg?', '.dmg içinde neden XML var?'),
    a: t(
      'The chunk tables live in an Apple property list after the data. Under resource-fork → blkx, each partition has an entry with its name and a Data element: a base64 "mish" block that lists the chunks with their type, sectors, offset and length.',
      'Parça tabloları verinin ardından gelen bir Apple özellik listesinde durur. resource-fork → blkx altında her bölümün adını ve bir Data öğesini taşıyan bir kaydı vardır: parçaları türü, sektörleri, konumu ve uzunluğuyla listeleyen base64 kodlu bir "mish" bloğu.',
    ),
  },
  {
    q: t('Is a .dmg file an executable?', '.dmg dosyası çalıştırılabilir mi?'),
    a: t(
      'No. It is a disk image that macOS mounts as a volume; the app inside is a separate Mach-O program. Its master checksum, a CRC-32 in the koly trailer, lets hdiutil verify the image before mounting.',
      'Hayır. macOS’un birim olarak bağladığı bir disk kalıbıdır; içindeki uygulama ayrı bir Mach-O programıdır. koly kapanışındaki CRC-32 olan ana sağlama, hdiutil’in kalıbı bağlamadan önce doğrulamasını sağlar.',
    ),
  },
];
