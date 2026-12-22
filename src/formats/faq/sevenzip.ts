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
      'Yes, when they are packed with LZMA2 or LZMA, as most 7z archives are, or with Deflate or Zstandard, or stored. Press Open next to a file in the Contents tab; your browser unpacks it and checks its CRC-32. In a solid archive everything before the file in its folder has to be unpacked too, so the file must end within the first 64 MB of it. Encrypted files and files packed with BCJ2, PPMd or BZip2 do not open, and the list says so.',
      'Evet: çoğu 7z arşivinde olduğu gibi LZMA2 ya da LZMA ile, Deflate ya da Zstandard ile sıkıştırıldılarsa veya sıkıştırılmadan saklandılarsa. İçerik sekmesinde dosyanın yanındaki Aç düğmesine basın; tarayıcınız dosyayı açar ve CRC-32’sini denetler. Katı (solid) arşivde dosyanın klasöründe ondan önce gelen her şeyin de açılması gerekir; bu yüzden dosya bunun ilk 64 MB’ı içinde bitmelidir. Şifreli dosyalar ve BCJ2, PPMd ya da BZip2 ile sıkıştırılanlar açılmaz; liste nedenini söyler.',
    ),
  },
  {
    q: t('What is a folder in 7z?', '7z’de klasör nedir?'),
    a: t(
      'Not a directory: a folder is one chain of coders (for example BCJ then LZMA2) that turns one packed stream into one unpacked stream. In a solid archive many files share a folder, so their sizes are listed in SubStreamsInfo and the last one is implied.',
      'Dizin değil: klasör, bir paketli akışı bir açılmış akışa dönüştüren tek bir kodlayıcı zinciridir (örneğin önce BCJ sonra LZMA2). Katı (solid) arşivde birçok dosya bir klasörü paylaşır; bu yüzden boyutları SubStreamsInfo içinde listelenir ve sonuncusu çıkarımla bulunur.',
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
