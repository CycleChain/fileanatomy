import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is the data.dat file in FTL: Faster Than Light?', 'FTL: Faster Than Light’taki data.dat dosyası nedir?'),
    a: t(
      'The resource archive of FTL versions before 1.6.1. data.dat holds the game data (XML events, blueprints, text) and resource.dat the images, audio and fonts. Both use the same layout: an index of 32-bit offsets, then one entry per file with its size, its path and its bytes, stored uncompressed.',
      'FTL’nin 1.6.1 öncesi sürümlerinin kaynak arşivi. data.dat oyun verisini (XML olaylar, blueprint’ler, metin), resource.dat ise görüntüleri, sesleri ve yazı tiplerini tutar. İkisi de aynı düzeni kullanır: 32 bitlik ofsetlerden bir dizin, ardından her dosya için boyutu, yolu ve byte’larıyla sıkıştırılmamış bir girdi.',
    ),
  },
  {
    q: t('How do I recognise an FTL .dat file from its bytes?', 'Bir FTL .dat dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It has no magic number. The first 4 bytes are a little-endian slot count N, and the next 4 × N bytes are offsets; each used offset points past the index, to a data size, a path length and a printable path such as data/blueprints.xml. In the sample, 04 00 00 00 is followed by the offsets 0x14, 0xAF, 0 and 0xF7.',
      'Sihirli sayısı yoktur. İlk 4 byte little-endian bir yuva sayısı N’dir ve sonraki 4 × N byte ofsetlerdir; dolu her ofset dizinin ötesini, bir veri boyutunu, bir yol uzunluğunu ve data/blueprints.xml gibi yazdırılabilir bir yolu gösterir. Örnekte 04 00 00 00’ın ardından 0x14, 0xAF, 0 ve 0xF7 ofsetleri gelir.',
    ),
  },
  {
    q: t('Why does the index of an FTL .dat file have empty slots?', 'FTL .dat dosyasının dizininde neden boş yuvalar var?'),
    a: t(
      'A slot holding 0 is unused. Spare slots let a tool add a file by writing its entry at the end of the archive and an offset into a free slot, without moving every entry to grow the index. Readers skip the zero slots.',
      '0 tutan bir yuva kullanılmıyordur. Boş yuvalar, bir aracın her girdiyi taşıyıp dizini büyütmeden, girdiyi arşivin sonuna ve ofsetini boş bir yuvaya yazarak dosya eklemesini sağlar. Okuyucular sıfır yuvaları atlar.',
    ),
  },
  {
    q: t('Is the data in an FTL .dat archive compressed or encrypted?', 'FTL .dat arşivindeki veri sıkıştırılmış ya da şifreli midir?'),
    a: t(
      'Neither. Each entry is a 32-bit data size, a 32-bit path length, the path without a closing NUL byte, then the file bytes exactly as they are on disk: XML and text read as plain text, images as PNG and audio as OGG.',
      'İkisi de değil. Her girdi 32 bitlik bir veri boyutu, 32 bitlik bir yol uzunluğu, sonunda NUL byte’ı olmayan yol ve ardından dosyanın diskteki hâliyle byte’larıdır: XML ve metin düz metin, görüntüler PNG, sesler OGG olarak okunur.',
    ),
  },
  {
    q: t('Why does my FTL mod tool not open the archive of FTL 1.6.1?', 'FTL mod aracım FTL 1.6.1’in arşivini neden açmıyor?'),
    a: t(
      'FTL 1.6.1 replaced data.dat and resource.dat with one ftl.dat in a new package format that starts with the magic PKG followed by a newline byte and adds hashes and compression. A file that starts with those bytes is not the 1.x layout shown here; tools must read it with a 1.6.1-aware reader.',
      'FTL 1.6.1, data.dat ve resource.dat yerine tek bir ftl.dat koydu; bu dosya PKG sihirli sayısı ve bir satır sonu byte’ıyla başlayan, hash ve sıkıştırma ekleyen yeni bir paket biçimindedir. Bu byte’larla başlayan bir dosya burada gösterilen 1.x düzeni değildir; araçların onu 1.6.1’i bilen bir okuyucuyla okuması gerekir.',
    ),
  },
  {
    q: t('Where is ftl.dat in the FTL install folder?', 'ftl.dat, FTL kurulum klasöründe nerede?'),
    a: t(
      'On Windows, ftl.dat sits directly in the game folder, for example steamapps\\common\\FTL Faster Than Light for the Steam version. On macOS it is inside the app bundle, in FTL.app/Contents/Resources. Versions before 1.6.1 have no ftl.dat: they keep data.dat and resource.dat in a resources subfolder instead.',
      'Windows’ta ftl.dat doğrudan oyun klasöründe durur; Steam sürümünde örneğin steamapps\\common\\FTL Faster Than Light içinde. macOS’ta uygulama paketinin içinde, FTL.app/Contents/Resources altındadır. 1.6.1 öncesi sürümlerde ftl.dat yoktur: bunun yerine data.dat ve resource.dat bir resources alt klasöründe tutulur.',
    ),
  },
  {
    q: t('Can I download ftl.dat here?', 'ftl.dat’ı buradan indirebilir miyim?'),
    a: t(
      'No: ftl.dat is part of the game and this site does not distribute game files. The sample on this page is a synthetic 332-byte archive with 4 index slots and 3 small text files, made only to show the layout. If your ftl.dat is missing or broken by a mod, restore it from your store, for example with Verify integrity of game files on Steam, or reinstall the game.',
      'Hayır: ftl.dat oyunun bir parçasıdır ve bu site oyun dosyası dağıtmaz. Bu sayfadaki örnek, yalnızca düzeni göstermek için hazırlanmış, 4 dizin yuvası ve 3 küçük metin dosyası içeren 332 byte’lık yapay bir arşivdir. ftl.dat dosyanız eksikse ya da bir mod onu bozduysa, mağazanızdan geri yükleyin; örneğin Steam’de Oyun dosyalarının bütünlüğünü doğrula ile ya da oyunu yeniden kurarak.',
    ),
  },
  {
    q: t('How do I open or inspect an FTL .dat file?', 'Bir FTL .dat dosyasını nasıl açar ya da incelerim?'),
    a: t(
      'For data.dat and resource.dat from versions before 1.6.1, open the file here: every index slot and every entry’s size, path and data are mapped to their bytes, and the file stays in your browser. Extracting a file means copying its data bytes out under its path, because nothing is compressed. ftl.dat from 1.6.1 and later starts with PKG and a newline byte; this page does not parse that format, so use a mod tool that supports it.',
      '1.6.1 öncesi sürümlerin data.dat ve resource.dat dosyaları için dosyayı burada açın: her dizin yuvası ve her girdinin boyutu, yolu ve verisi byte’larına eşlenir; dosya tarayıcınızdan çıkmaz. Hiçbir şey sıkıştırılmadığı için bir dosyayı çıkarmak, veri byte’larını kendi yolu altına kopyalamak demektir. 1.6.1 ve sonrasındaki ftl.dat, PKG ve bir satır sonu byte’ıyla başlar; bu sayfa o formatı ayrıştırmaz, bu yüzden onu destekleyen bir mod aracı kullanın.',
    ),
  },
];
