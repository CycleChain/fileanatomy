import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an Ogg file?', 'Bir Ogg dosyası nasıl tanınır?'),
    a: t(
      'Every Ogg page starts with the capture pattern "OggS", bytes 4F 67 67 53, so a valid file has them at offset 0 followed by stream structure version 0x00. The first page also has the BOS flag (0x02) set in its header type byte at offset 5.',
      'Her Ogg sayfası "OggS" yakalama deseniyle, yani 4F 67 67 53 byte’larıyla başlar; geçerli bir dosyada bu imza ofset 0’dadır ve ardından 0x00 sürüm byte’ı gelir. İlk sayfada ofset 5’teki başlık tipi byte’ında BOS bayrağı (0x02) da açıktır.'
    ),
  },
  {
    q: t('What is the structure of an Ogg page?', 'Bir Ogg sayfasının yapısı nasıldır?'),
    a: t(
      'A page has a 27-byte header (capture pattern, version, header type, 64-bit granule position, serial number, page sequence number, CRC-32, segment count), then a lacing table of up to 255 bytes, then the segment data. Packets are split into segments of up to 255 bytes, one lacing value each; a lacing value below 255 ends a packet, and a packet that does not end on the page continues on the next one.',
      'Bir sayfa 27 byte’lık başlıkla (yakalama deseni, sürüm, başlık tipi, 64 bit granül konumu, seri numarası, sayfa sıra numarası, CRC-32, segment sayısı) başlar; ardından en çok 255 byte’lık segment (lacing) tablosu ve segment verisi gelir. Paketler en çok 255 byte’lık segmentlere bölünür ve her segmentin bir lacing değeri vardır; 255’ten küçük bir lacing değeri paketi bitirir, sayfada bitmeyen paket sonraki sayfada devam eder.'
    ),
  },
  {
    q: t('What byte order does Ogg use, and how big can a page be?', 'Ogg hangi byte sırasını kullanır, bir sayfa en çok ne kadar büyük olabilir?'),
    a: t(
      'All multi-byte header fields are little-endian. With 255 segments of 255 bytes each, a page is at most 27 + 255 + 65 025 = 65 307 bytes.',
      'Başlıktaki çok byte’lı alanların hepsi little-endian’dır. 255 byte’lık 255 segmentle bir sayfa en çok 27 + 255 + 65 025 = 65 307 byte olur.'
    ),
  },
  {
    q: t('How is an Ogg page checksummed?', 'Bir Ogg sayfasının sağlaması nasıl yapılır?'),
    a: t(
      'Each page carries a CRC-32 at offset 22 using polynomial 0x04C11DB7, initial value 0, no bit reflection and no final XOR. It is computed over the whole page, header and data, with the four CRC bytes set to zero; this differs from the reflected CRC-32 used by ZIP and PNG.',
      'Her sayfa ofset 22’de bir CRC-32 taşır: polinom 0x04C11DB7, başlangıç değeri 0, bit yansıtma yok, son XOR yok. Sağlama, CRC’nin dört byte’ı sıfırlanarak başlık ve veri dahil sayfanın tamamı üzerinden hesaplanır; bu, ZIP ve PNG’deki yansıtılmış CRC-32’den farklıdır.'
    ),
  },
  {
    q: t('What is the difference between .ogg, .oga and .opus?', '.ogg, .oga ve .opus arasındaki fark nedir?'),
    a: t(
      'Ogg is only the container; the codec is identified by the first packet of each logical stream, such as byte 0x01 followed by "vorbis" for Vorbis or "OpusHead" for Opus. By convention .ogg usually holds Vorbis, .oga is Ogg audio in general and .opus holds Opus, whose granule position always counts samples at 48 kHz.',
      'Ogg yalnızca bir kapsayıcıdır; kodek, her mantıksal akışın ilk paketinden anlaşılır: Vorbis için 0x01 byte’ı ve ardından "vorbis", Opus için "OpusHead". Alışkanlık olarak .ogg çoğunlukla Vorbis, .oga genel olarak Ogg ses, .opus ise Opus içerir; Opus’ta granül konumu her zaman 48 kHz’deki örnek sayısını sayar.'
    ),
  },
  {
    q: t('How do Ogg files get damaged, and how do players recover?', 'Ogg dosyaları nasıl bozulur, oynatıcılar nasıl toparlar?'),
    a: t(
      'Common faults are truncated last pages, a missing EOS flag, pages whose CRC no longer matches, and gaps in the page sequence number after lost data. Because every page starts with "OggS", a reader can skip damaged bytes by scanning for the next capture pattern and checking its CRC.',
      'Sık görülen sorunlar kesilmiş son sayfalar, eksik EOS bayrağı, CRC’si artık tutmayan sayfalar ve veri kaybından sonra sayfa sıra numarasındaki boşluklardır. Her sayfa "OggS" ile başladığından okuyucu, bir sonraki yakalama desenini arayıp CRC’sini doğrulayarak bozuk byte’ları atlayabilir.'
    ),
  },
  {
    q: t('Can I inspect an Ogg file on this site?', 'Bir Ogg dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes. Open the file here and every page header, its recomputed CRC, the packets and the Opus or Vorbis headers are mapped in the browser; the file never leaves your device. Up to 10 000 pages are listed, and codec headers are decoded only when the packet fits wholly in one page.',
      'Evet. Dosyayı burada açın; her sayfa başlığı, yeniden hesaplanan CRC, paketler ve Opus ya da Vorbis başlıkları tarayıcıda eşlenir, dosya cihazınızdan çıkmaz. En çok 10 000 sayfa listelenir; kodek başlıkları yalnızca paket tek bir sayfaya tamamen sığıyorsa çözülür.'
    ),
  },
];
