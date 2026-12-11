import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a Heaps .pak file?', 'Heaps .pak dosyası nedir?'),
    a: t(
      'It is the resource archive of the Heaps game engine (hxd.fmt.pak), used by games built with Haxe and Heaps, such as Dead Cells and Northgard. The pak builder packs the res folder into one file: a header, a tree of directory and file entries, the DATA marker, then the files’ bytes back to back, uncompressed.',
      'Heaps oyun motorunun (hxd.fmt.pak) kaynak arşividir; Dead Cells ve Northgard gibi Haxe ve Heaps ile yapılan oyunlarda kullanılır. Pak oluşturucusu res klasörünü tek dosyaya paketler: başlık, dizin ve dosya girdilerinden oluşan ağaç, DATA işaretçisi, ardından dosyaların byte’ları arka arkaya ve sıkıştırmasız.',
    ),
  },
  {
    q: t('How do I recognise a Heaps .pak from its bytes?', 'Bir Heaps .pak dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the three letters "PAK" and a version byte, which is 0. The little-endian 32-bit value at offset 4 is the header size, and the four bytes "DATA" sit just before that offset. The root entry at offset 12 is a directory with an empty name, so bytes 12 and 13 are usually 00 01. A Quake PAK starts with "PACK" instead.',
      '"PAK" harfleri ve 0 olan bir sürüm byte’ı ile başlar. 4. konumdaki little-endian 32 bit değer başlık boyutudur ve "DATA" byte’ları tam bu konumun önünde durur. 12. konumdaki kök girdi adı boş bir dizindir; bu yüzden 12. ve 13. byte’lar çoğunlukla 00 01’dir. Quake PAK ise "PACK" ile başlar.',
    ),
  },
  {
    q: t('Where does a file’s data start in a Heaps .pak?', 'Heaps .pak içinde bir dosyanın verisi nerede başlar?'),
    a: t(
      'Each file entry stores a data position counted from the end of the header, not from the start of the file. Add the header size at offset 4: in this sample hello.txt has position 0 and header size 78, so its 25 bytes start at file offset 78, right after "DATA".',
      'Her dosya girdisi, dosyanın başından değil başlığın bitişinden sayılan bir veri konumu saklar. Buna 4. konumdaki başlık boyutunu ekleyin: bu örnekte hello.txt’nin konumu 0, başlık boyutu 78’dir; bu yüzden 25 byte’ı "DATA"dan hemen sonra, 78. dosya konumunda başlar.',
    ),
  },
  {
    q: t('What checksum does a Heaps .pak use?', 'Heaps .pak hangi sağlama toplamını kullanır?'),
    a: t(
      'Every file entry ends with a 32-bit Adler-32 of the file’s bytes, computed by the pak builder; it lets tools spot a changed or damaged file without unpacking. The tree itself has no checksum.',
      'Her dosya girdisi, dosya byte’larının 32 bitlik Adler-32 değeriyle biter; bu değeri pak oluşturucusu hesaplar; araçlar değişmiş ya da bozulmuş bir dosyayı paketi açmadan bulabilir. Ağacın kendisinin sağlama toplamı yoktur.',
    ),
  },
  {
    q: t('Why are there zero bytes between files in some .pak files?', 'Bazı .pak dosyalarında dosyalar arasında neden sıfır byte’lar var?'),
    a: t(
      'The builder has an alignment option. With it, zero bytes pad the header so its size is a multiple of the alignment, and each file is followed by padding up to the next multiple. The writer always adds at least one byte, so a file that already ends aligned gets a whole block of zeros.',
      'Oluşturucunun bir hizalama seçeneği vardır. Bu seçenekle sıfır byte’lar başlığı hizalamanın katına tamamlar ve her dosyanın ardından bir sonraki kata kadar dolgu gelir. Yazıcı her zaman en az bir byte ekler; bu yüzden zaten hizalı biten bir dosyanın ardına bütün bir sıfır bloğu gelir.',
    ),
  },
];
