import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a .deb file from its bytes?', 'Bir .deb dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'A .deb starts with the ar signature !<arch> and a newline (21 3C 61 72 63 68 3E 0A), and its first member is named debian-binary, so the text "debian-binary" sits at offset 8.',
      '.deb dosyası ar imzası !<arch> ve bir satır sonuyla (21 3C 61 72 63 68 3E 0A) başlar; ilk üyesinin adı debian-binary olduğu için 8. ofsette "debian-binary" metni bulunur.',
    ),
  },
  {
    q: t('What is inside a Debian package?', 'Bir Debian paketinin içinde ne var?'),
    a: t(
      'Three ar members in a fixed order: debian-binary holding the format version "2.0", control.tar (the control file with the package name, version and dependencies, plus maintainer scripts and md5sums) and data.tar (the files to install). Both tars are usually compressed with gzip, xz or zstd.',
      'Sabit sırada üç ar üyesi: biçim sürümü "2.0"ı tutan debian-binary, control.tar (paket adı, sürüm ve bağımlılıkları içeren control dosyası, bakımcı betikleri ve md5sums) ve data.tar (kurulacak dosyalar). İki tar da genellikle gzip, xz ya da zstd ile sıkıştırılır.',
    ),
  },
  {
    q: t('How is an ar member header laid out?', 'Bir ar üye başlığı nasıl dizilir?'),
    a: t(
      'Each header is 60 bytes of ASCII: a 16-byte name, 12-byte modification time, 6-byte owner and group ids, an 8-byte octal mode, a 10-byte decimal size and the two bytes ` and newline. All numbers are text padded with spaces, so a header is readable in any text editor.',
      'Her başlık 60 byte ASCII’dir: 16 byte ad, 12 byte değişiklik zamanı, 6’şar byte sahip ve grup kimliği, 8 byte sekizlik kip, 10 byte onluk boyut ve ` ile satır sonu byte’ları. Tüm sayılar boşlukla doldurulmuş metindir, bu yüzden başlık herhangi bir metin düzenleyicide okunabilir.',
    ),
  },
  {
    q: t('Why is there a newline after some members?', 'Bazı üyelerden sonra neden bir satır sonu var?'),
    a: t(
      'ar keeps every member header at an even offset, so a member with an odd size is followed by one padding byte, a newline (0A). The size field does not count it.',
      'ar her üye başlığını çift ofsette tutar; boyutu tek olan bir üyeden sonra bir dolgu byte’ı, yani satır sonu (0A) gelir. Boyut alanı bu byte’ı saymaz.',
    ),
  },
  {
    q: t('Is a .deb the same as a static library (.a)?', '.deb ile statik kütüphane (.a) aynı şey mi?'),
    a: t(
      'They share the ar container: a static library is an ar archive of object files, usually with a symbol table member named "/" or "__.SYMDEF". A .deb is an ar archive whose members are the version file and two tar archives.',
      'İkisi de ar kapsayıcısını kullanır: statik kütüphane, genellikle "/" ya da "__.SYMDEF" adlı bir sembol tablosu üyesi olan, nesne dosyalarından oluşan bir ar arşividir. .deb ise üyeleri sürüm dosyası ve iki tar arşivi olan bir ar arşividir.',
    ),
  },
  {
    q: t('How do I see the files in a .deb without installing it?', 'Bir .deb paketindeki dosyaları kurmadan nasıl görürüm?'),
    a: t(
      'On Debian and Ubuntu, dpkg-deb -c package.deb lists them. A package whose tars end in .tar.gz or .tar.xz can also be read on this page: go to the Contents tab and press Open next to data.tar.gz or data.tar.xz. The Contents tab then lists the files the package installs, each with an Open button of its own. The control tar opens the same way and holds the control file and the maintainer scripts. The limit is 64 MB unpacked. The page does not unpack .tar.zst, which current Ubuntu packages use.',
      'Debian ve Ubuntu’da dpkg-deb -c paket.deb komutu onları listeler. Tar’ları .tar.gz ya da .tar.xz ile biten bir paketi bu sayfada da okuyabilirsiniz: İçerik sekmesine geçin ve data.tar.gz ya da data.tar.xz’nin yanındaki Aç düğmesine basın. İçerik sekmesi bu kez paketin kuracağı dosyaları listeler; her birinin kendi Aç düğmesi vardır. control tar’ı da aynı biçimde açılır; içinde control dosyası ve bakımcı betikleri bulunur. Sınır, açılmış hâlde 64 MB’tır. Sayfa, güncel Ubuntu paketlerinin kullandığı .tar.zst dosyalarını açmaz.',
    ),
  },
];
