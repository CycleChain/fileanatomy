import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an .lzma file?', '.lzma dosyası nedir?'),
    a: t(
      'An .lzma file is one stream of LZMA data behind a 13-byte header. The format comes from the LZMA SDK and is also called LZMA alone. It packs a single file and keeps no name, so several files are first joined with tar into a .tar.lzma or .tlz. The .xz format has replaced it: it adds a signature, checksums and an index.',
      '.lzma dosyası, 13 byte’lık bir başlığın ardından gelen tek bir LZMA veri akışıdır. Format LZMA SDK’dan gelir ve “LZMA alone” diye de anılır. Tek bir dosyayı paketler ve adını saklamaz; bu yüzden birden çok dosya önce tar ile birleştirilir ve .tar.lzma ya da .tlz olur. Yerini, imza, sağlama ve dizin ekleyen .xz formatı almıştır.',
    ),
  },
  {
    q: t('How do I open an .lzma file?', '.lzma dosyası nasıl açılır?'),
    a: t(
      'xz -d file.lzma or lzma -d file.lzma unpacks it on Linux and macOS, and 7-Zip opens it on Windows. For a .tar.lzma, tar -xf archive.tar.lzma works where xz is installed. To look inside without unpacking, open the file on this page: the Contents tab lists the files of the tar, or the one file it holds, and Open shows one of them. This runs in your browser and reaches the first 64 MB of unpacked data.',
      'Linux ve macOS’ta xz -d dosya.lzma ya da lzma -d dosya.lzma komutu açar; Windows’ta 7-Zip açar. Bir .tar.lzma için xz kuruluysa tar -xf arsiv.tar.lzma yeterlidir. Çıkarmadan içine bakmak için dosyayı bu sayfada açın: İçerik sekmesi tar’daki dosyaları ya da içindeki tek dosyayı listeler, Aç düğmesi de birini gösterir. Bu iş tarayıcınızda yapılır ve açılmış verinin ilk 64 MB’ına ulaşır.',
    ),
  },
  {
    q: t('How do I recognise an .lzma file by its bytes?', 'Bir .lzma dosyası byte’larından nasıl tanınır?'),
    a: t(
      'It has no signature. Most files start with 5D 00 00, because 5D stands for the usual settings lc 3, lp 0 and pb 2, and the dictionary size after it is usually a power of two. This page asks for more: a valid settings byte, a dictionary size that xz accepts, an unpacked size under 256 GiB or eight FF bytes, then a zero byte and a start that an encoder can write. A file that passes all this by chance is possible, but rare.',
      'İmzası yoktur. Dosyaların çoğu 5D 00 00 ile başlar, çünkü 5D alışılmış lc 3, lp 0 ve pb 2 ayarlarının karşılığıdır ve ardından gelen sözlük boyutu genellikle ikinin bir kuvvetidir. Bu sayfa daha fazlasını arar: geçerli bir ayar byte’ı, xz’nin kabul ettiği bir sözlük boyutu, 256 GiB’tan küçük bir açık boyut ya da sekiz FF byte’ı, ardından bir sıfır byte’ı ve bir kodlayıcının yazabileceği bir başlangıç. Bunların hepsini rastlantıyla karşılayan bir dosya olabilir, ama seyrektir.',
    ),
  },
  {
    q: t('What is in the 13-byte header?', '13 byte’lık başlıkta ne var?'),
    a: t(
      'Byte 0 holds the settings as (pb × 5 + lp) × 9 + lc. Bytes 1 to 4 are the dictionary size and bytes 5 to 12 the unpacked size, both little-endian. A program that packs a stream does not know the size when it writes the header; it puts eight FF bytes there and closes the data with an end marker. The sample on this page is such a file, and xz always writes them that way.',
      'Byte 0 ayarları (pb × 5 + lp) × 9 + lc olarak tutar. 1–4. byte’lar sözlük boyutu, 5–12. byte’lar açık boyuttur; ikisi de little-endian’dır. Bir akışı paketleyen program başlığı yazarken boyutu bilmez; oraya sekiz FF byte’ı koyar ve veriyi bir bitiş işaretiyle kapatır. Bu sayfadaki örnek böyle bir dosyadır; xz .lzma dosyalarını her zaman böyle yazar.',
    ),
  },
  {
    q: t('How do I check whether an .lzma file is damaged?', 'Bir .lzma dosyasının bozuk olup olmadığı nasıl anlaşılır?'),
    a: t(
      'Only by unpacking it, as xz -t file.lzma does, and even then without proof: the format has no checksum. A changed byte turns what follows into nonsense, and that usually leads to an impossible copy or a wrong end, which this page reports. The bytes that came out before that point may already be wrong. If you still have the original, compare the two, or pack it as .xz, which carries a check.',
      'Yalnızca açarak; xz -t dosya.lzma bunu yapar, ama bu bile kanıt sayılmaz: formatta sağlama yoktur. Değişen bir byte ardından gelenleri anlamsızlaştırır; bu da çoğu zaman olanaksız bir kopyaya ya da yanlış bir bitişe yol açar ve bu sayfa bunu bildirir. O noktadan önce çıkan byte’lar da yanlış olabilir. Özgün dosya elinizdeyse ikisini karşılaştırın ya da onu sağlama taşıyan .xz olarak paketleyin.',
    ),
  },
  {
    q: t('What is the difference between .lzma and .xz?', '.lzma ile .xz arasındaki fark nedir?'),
    a: t(
      'Both hold LZMA data, but .lzma is only a header and the data. An .xz file starts with the signature FD 37 7A 58 5A 00, cuts the data into LZMA2 chunks and blocks, and adds a check of the unpacked data and an index. Two .xz files joined with cat are a valid file; after an .lzma stream nothing may follow, and xz reports an error there.',
      'İkisi de LZMA verisi tutar, ama .lzma yalnızca bir başlık ile veridir. .xz dosyası FD 37 7A 58 5A 00 imzasıyla başlar, veriyi LZMA2 parçalarına ve bloklara böler, açılmış verinin sağlamasını ve bir dizin ekler. cat ile uç uca eklenen iki .xz dosyası geçerli bir dosyadır; .lzma akışının ardından ise hiçbir şey gelemez ve xz orada hata verir.',
    ),
  },
];
