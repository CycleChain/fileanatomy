import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .tsm file in InfluxDB?', 'InfluxDB’de .tsm dosyası nedir?'),
    a: t(
      'A TSM (time-structured merge tree) file is the read-only, compressed storage file of the InfluxDB 1.x and 2.x storage engine. Points arrive in the write-ahead log and the in-memory cache, and compactions write them out as TSM files under the shard’s data directory, named like 000000001-000000001.tsm.',
      'TSM (time-structured merge tree) dosyası, InfluxDB 1.x ve 2.x depolama motorunun salt okunur, sıkıştırılmış depolama dosyasıdır. Noktalar önce önden yazma günlüğüne (WAL) ve bellekteki önbelleğe gelir; sıkıştırmalar (compaction) onları shard’ın veri dizinine 000000001-000000001.tsm gibi adlı TSM dosyaları olarak yazar.',
    ),
  },
  {
    q: t('How do I recognise a TSM file from its bytes?', 'Bir TSM dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the 4-byte magic 16 D1 16 D1 followed by the version byte 01. The last 8 bytes are a big-endian offset that points back into the file, at the start of the index; in a healthy file it is smaller than the file size minus 8.',
      'Dosya 4 byte’lık 16 D1 16 D1 sihirli sayısı ve ardından 01 sürüm byte’ı ile başlar. Son 8 byte, dosyanın içinde dizinin başlangıcını gösteren big-endian bir ofsettir; sağlam bir dosyada dosya boyutunun 8 eksiğinden küçüktür.',
    ),
  },
  {
    q: t('How is a TSM file laid out?', 'TSM dosyasının düzeni nasıldır?'),
    a: t(
      'Four parts: a 5-byte header, the data blocks, the index and an 8-byte footer. Each block is a CRC-32, a block type byte (0 float, 1 integer, 2 boolean, 3 string, 4 unsigned), a varint length of the timestamp section, the encoded timestamps and the encoded values. The index lists every key in sorted order with its block type, entry count and 28-byte entries: min time, max time, block offset and block size, all big-endian.',
      'Dört kısım: 5 byte’lık başlık, veri blokları, dizin ve 8 byte’lık alt bilgi. Her blok bir CRC-32, bir blok türü byte’ı (0 float, 1 tamsayı, 2 mantıksal, 3 metin, 4 işaretsiz), zaman damgası bölümünün varint uzunluğu, kodlanmış zaman damgaları ve kodlanmış değerlerden oluşur. Dizin her anahtarı sıralı olarak blok türü, girdi sayısı ve 28 byte’lık girdileriyle listeler: en erken zaman, en geç zaman, blok ofseti ve blok boyutu; hepsi big-endian.',
    ),
  },
  {
    q: t('What does #!~# mean in a TSM key?', 'TSM anahtarındaki #!~# ne anlama gelir?'),
    a: t(
      'It separates the series key from the field name. The sample’s key cpu,host=a#!~#usage is the measurement cpu with the tag host=a, and the field usage. Each field of a series is stored under its own key, so a series with three fields has three index keys.',
      'Seri anahtarını alan adından ayırır. Örnekteki cpu,host=a#!~#usage anahtarı, host=a etiketli cpu ölçümü ve usage alanıdır. Bir serinin her alanı kendi anahtarı altında saklanır; üç alanlı bir seri üç dizin anahtarı taşır.',
    ),
  },
  {
    q: t('How are timestamps and values compressed?', 'Zaman damgaları ve değerler nasıl sıkıştırılır?'),
    a: t(
      'The high 4 bits of each section’s first byte name the encoding. Timestamps and integers use 0 uncompressed, 1 simple8b or 2 run-length; for timestamps the low 4 bits are the log10 of the divisor applied to the deltas. Floats use Gorilla XOR (1), booleans are bit-packed (1) and strings are Snappy-compressed (1). In the sample both timestamp sections start with 0x2A: run-length with a divisor of 10^10 ns, so a delta of 1 is 10 seconds.',
      'Her bölümün ilk byte’ının üst 4 biti kodlamayı söyler. Zaman damgaları ve tamsayılar 0 sıkıştırmasız, 1 simple8b ya da 2 run-length kullanır; zaman damgalarında alt 4 bit farklara uygulanan bölenin log10 değeridir. Float değerler Gorilla XOR (1), mantıksal değerler bit paketleme (1), metinler Snappy (1) kullanır. Örnekte iki zaman damgası bölümü de 0x2A ile başlar: 10^10 ns bölenli run-length, yani 1’lik fark 10 saniyedir.',
    ),
  },
];
