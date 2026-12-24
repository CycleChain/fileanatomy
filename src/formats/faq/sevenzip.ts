import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a 7z file from its bytes?', 'Bir 7z dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the six bytes 37 7A BC AF 27 1C: "7z" and four fixed bytes. Next come the format version (0.4 today) and a CRC-32 that protects the following 20 bytes.',
      '37 7A BC AF 27 1C altı byte’ıyla başlar: "7z" ve dört sabit byte. Ardından biçim sürümü (bugün 0.4) ve sonraki 20 byte’ı koruyan bir CRC-32 gelir.',
    ),
  },
  {
    q: t('Why is the 7z file list at the end of the file?', '7z dosya listesi neden dosyanın sonunda?'),
    a: t(
      'So 7-Zip can write the archive in one pass: it compresses the data first, then writes the header that describes it and finally fills in the offset, size and CRC in the start header.',
      '7-Zip arşivi tek geçişte yazabilsin diye: önce veriyi sıkıştırır, sonra onu tanımlayan başlığı yazar ve en son başlangıç başlığındaki konum, boyut ve CRC’yi doldurur.',
    ),
  },
  {
    q: t('Why are the file names not readable in the bytes of most 7z archives?', 'Çoğu 7z arşivinin byte’larında dosya adları neden okunamıyor?'),
    a: t(
      'By default 7-Zip compresses the header too: the end of the file then holds an encoded header (property 0x17) that only describes a packed stream. The names are inside that stream, compressed with LZMA. This page unpacks it, checks its CRC-32 and lists the files in the Contents tab. Archives made with -mhc=off keep a plain header, whose fields you can see byte by byte. If the header was encrypted (-mhe=on), the names cannot be read without the password.',
      '7-Zip varsayılan olarak başlığı da sıkıştırır: dosyanın sonunda yalnızca bir paketli akışı tanımlayan kodlanmış bir başlık (özellik 0x17) bulunur. Adlar LZMA ile sıkıştırılmış olarak o akışın içindedir. Bu sayfa akışı açar, CRC-32’sini denetler ve dosyaları İçerik sekmesinde listeler. -mhc=off ile yapılan arşivlerde başlık düz kalır; alanlarını byte byte görebilirsiniz. Başlık şifrelendiyse (-mhe=on) adlar parola olmadan okunamaz.',
    ),
  },
  {
    q: t('Can I open the files in a 7z archive here?', 'Bir 7z arşivindeki dosyaları burada açabilir miyim?'),
    a: t(
      'Yes, when they are packed with LZMA2 or LZMA, as most 7z archives are, or with BZip2, PPMd, Deflate, Deflate64 or Zstandard, or stored. The filters for program code, such as BCJ and BCJ2, and Delta are undone too. Press Open next to a file in the Contents tab; your browser unpacks it and checks its CRC-32. In a solid archive everything before the file in its folder has to be unpacked too, so the file must end within the first 64 MB of it. Encrypted files do not open, nor do files packed with a method from outside 7-Zip, such as Brotli or LZ4, or with PPMd set to more than 256 MB of memory; the list gives the reason.',
      'Evet: çoğu 7z arşivinde olduğu gibi LZMA2 ya da LZMA ile veya BZip2, PPMd, Deflate, Deflate64 ya da Zstandard ile sıkıştırıldılarsa ya da sıkıştırılmadan saklandılarsa. BCJ ve BCJ2 gibi program kodu filtreleri ile Delta da geri alınır. İçerik sekmesinde dosyanın yanındaki Aç düğmesine basın; tarayıcınız dosyayı açar ve CRC-32’sini denetler. Katı (solid) arşivde dosyanın klasöründe ondan önce gelen her şeyin de açılması gerekir; bu yüzden dosya bunun ilk 64 MB’ı içinde bitmelidir. Şifreli dosyalar, Brotli ya da LZ4 gibi 7-Zip’in kendisinde bulunmayan bir yöntemle sıkıştırılanlar ve 256 MB’tan fazla bellek isteyen PPMd verileri açılmaz; liste nedenini söyler.',
    ),
  },
  {
    q: t('What is BCJ2, and why do some 7z archives have four packed streams for one file?', 'BCJ2 nedir ve bazı 7z arşivlerinde bir dosya için neden dört paketli akış var?'),
    a: t(
      'BCJ2 is a filter for x86 programs. A call or a jump in x86 code holds the distance to its target, so two calls of the same function look different. BCJ2 takes these targets out of the code, turns them into addresses and splits the data into four streams: the code, the targets of calls (opcode E8), the targets of jumps (E9 and 0F 80 to 0F 8F), and bits that say where a target was taken out. The first three are then packed, usually with LZMA or LZMA2. BCJ does the same change in place and keeps one stream.',
      'BCJ2, x86 programları için bir filtredir. x86 kodunda bir çağrı ya da atlama, hedefine olan uzaklığı tutar; bu yüzden aynı fonksiyona yapılan iki çağrı farklı görünür. BCJ2 bu hedefleri koddan çıkarır, adrese çevirir ve veriyi dört akışa böler: kod, çağrıların (E8 işlem kodu) hedefleri, atlamaların (E9 ve 0F 80–0F 8F) hedefleri ve bir hedefin nereden çıkarıldığını söyleyen bitler. Sonra ilk üçü genellikle LZMA ya da LZMA2 ile sıkıştırılır. BCJ aynı dönüşümü yerinde yapar ve tek akış bırakır.',
    ),
  },
  {
    q: t('What is a folder in 7z?', '7z’de klasör nedir?'),
    a: t(
      'Not a directory: a folder is one chain of coders (for example BCJ then LZMA2) that turns one packed stream, or four with BCJ2, into one unpacked stream. In a solid archive many files share a folder, so their sizes are listed in SubStreamsInfo and the last one is implied.',
      'Dizin değil: klasör, bir paketli akışı (BCJ2 ile dört akışı) bir açılmış akışa dönüştüren tek bir kodlayıcı zinciridir (örneğin önce BCJ sonra LZMA2). Katı (solid) arşivde birçok dosya bir klasörü paylaşır; bu yüzden boyutları SubStreamsInfo içinde listelenir ve sonuncusu çıkarımla bulunur.',
    ),
  },
  {
    q: t('How does 7z store numbers?', '7z sayıları nasıl saklar?'),
    a: t(
      'As variable-length NUMBERs: the count of leading 1 bits in the first byte says how many little-endian bytes follow, and the rest of the first byte holds the high bits. Values under 128 take one byte.',
      'Değişken uzunluklu NUMBER olarak: ilk byte’taki baştaki 1 bitlerinin sayısı, ardından kaç little-endian byte geldiğini söyler; ilk byte’ın kalanı yüksek bitleri taşır. 128’in altındaki değerler bir byte tutar.',
    ),
  },
];
