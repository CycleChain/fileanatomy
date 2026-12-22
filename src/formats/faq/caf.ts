import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a CAF file?', 'CAF dosyası nedir?'),
    a: t(
      'CAF (Core Audio Format) is Apple’s container for audio of any codec. The file starts with “caff”, then a chain of chunks: desc describes the format, data holds the audio, and pakt lists the packets when their sizes vary. The extension is .caf.',
      'CAF (Core Audio Format), Apple’ın her codec’teki ses için kullanılabilen kapsayıcısıdır. Dosya “caff” ile başlar, ardından bir blok zinciri gelir: desc biçimi tanımlar, data sesi tutar, pakt ise boyutları değişen paketleri listeler. Uzantısı .caf’tır.',
    ),
  },
  {
    q: t('How do I recognise a CAF file from its bytes?', 'Bir CAF dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A CAF file starts with 63 61 66 66 00 01 00 00: “caff”, the version 1 and 16 zero flag bits. The desc chunk (64 65 73 63) follows at offset 8.',
      'CAF dosyası 63 61 66 66 00 01 00 00 ile başlar: “caff”, sürüm 1 ve sıfır olan 16 bayrak biti. 8 ofsetinde desc bloğu (64 65 73 63) gelir.',
    ),
  },
  {
    q: t('How do I open or convert a CAF file?', 'CAF dosyasını nasıl açar ya da dönüştürürüm?'),
    a: t(
      'On a Mac, the built-in afinfo and afconvert commands read CAF; ffmpeg reads it on other systems too. ffmpeg -i in.caf out.wav decodes the sound to 16-bit PCM. If the file holds AAC, ffmpeg -i in.caf -c copy out.m4a moves it to another container without encoding it again.',
      'Mac’te hazır gelen afinfo ve afconvert komutları CAF okur; ffmpeg başka sistemlerde de okur. ffmpeg -i in.caf out.wav sesi 16 bit PCM’e çözer. Dosyada AAC varsa ffmpeg -i in.caf -c copy out.m4a onu yeniden kodlamadan başka bir kapsayıcıya taşır.',
    ),
  },
  {
    q: t('Is CAF lossless or compressed?', 'CAF kayıpsız mı, sıkıştırılmış mı?'),
    a: t(
      'It can be either, because CAF is a container and not a codec. The format ID in the desc chunk decides: lpcm is uncompressed, alac and flac are lossless, and aac and ima4 are lossy. This page’s sample is lpcm.',
      'İkisi de olabilir, çünkü CAF bir codec değil, kapsayıcıdır. Kararı desc bloğundaki biçim kimliği verir: lpcm sıkıştırılmamış, alac ve flac kayıpsız, aac ve ima4 kayıplıdır. Bu sayfadaki örnek lpcm’dir.',
    ),
  },
  {
    q: t('Can a CAF file be larger than 4 GB?', 'CAF dosyası 4 GB’tan büyük olabilir mi?'),
    a: t(
      'Yes. Every chunk size is a signed 64-bit number, so the format has no 4 GiB limit like WAV and AIFF. This page opens files up to 512 MB, because the whole file is read in the browser.',
      'Evet. Her blok boyutu işaretli 64 bitlik bir sayıdır; bu yüzden formatta WAV ve AIFF’teki 4 GiB sınırı yoktur. Bu sayfa 512 MB’a kadar dosya açar, çünkü dosyanın tamamı tarayıcıda okunur.',
    ),
  },
  {
    q: t('Is CAF big-endian or little-endian?', 'CAF big-endian mı, little-endian mı?'),
    a: t(
      'All header fields are big-endian; the audio may be either. For PCM, bit 1 of the format flags in the desc chunk says which: 0 means big-endian and 1 little-endian. This page’s sample has flags 0, and the stream preset has flags 2 with little-endian samples.',
      'Bütün başlık alanları big-endian’dır; ses ikisinden biri olabilir. PCM’de hangisi olduğunu desc bloğundaki biçim bayraklarının 1. biti söyler: 0 big-endian, 1 little-endian demektir. Bu sayfadaki örnekte bayraklar 0’dır; akış ön ayarında ise 2’dir ve örnekler little-endian’dır.',
    ),
  },
  {
    q: t('What does a data chunk size of -1 mean?', 'data bloğunun boyutunun -1 olması ne demektir?'),
    a: t(
      'It means the length was not known when the header was written, and the audio runs to the end of the file. The specification allows this only for data, and only as the last chunk. A recording that was interrupted can therefore still be read. The stream preset has this size, stored as eight FF bytes.',
      'Başlık yazılırken uzunluğun bilinmediği ve sesin dosyanın sonuna kadar sürdüğü anlamına gelir. Belirtim buna yalnızca data için ve yalnızca son blok olduğunda izin verir. Yarıda kesilen bir kayıt bu sayede yine okunabilir. Akış ön ayarında boyut böyledir ve sekiz FF byte’ı olarak saklanır.',
    ),
  },
  {
    q: t('What is the packet table (pakt) in a CAF file?', 'CAF dosyasındaki paket tablosu (pakt) nedir?'),
    a: t(
      'It lists the size of each packet when a codec such as AAC makes packets of different lengths. Sizes are variable-length integers with 7 bits per byte, high bits first: in the AAC preset, 81 2B means 171 bytes. The table also says how many frames to drop at the start and the end: 2,112 and 832 there, which leaves 3,200.',
      'AAC gibi bir codec farklı uzunlukta paketler ürettiğinde her paketin boyutunu listeler. Boyutlar, byte başına 7 bit taşıyan ve yüksek bitleri önce yazan değişken uzunluklu tamsayılardır: AAC ön ayarında 81 2B, 171 byte demektir. Tablo baştan ve sondan kaç çerçevenin atılacağını da söyler: orada 2.112 ve 832; geriye 3.200 çerçeve kalır.',
    ),
  },
];
