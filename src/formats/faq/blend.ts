import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How is a .blend file organised?', 'Bir .blend dosyası nasıl düzenlenir?'),
    a: t(
      'As Blender’s memory written to disk: a header, then file blocks, each a block header and a copy of one or more C structs. Datablocks such as objects (OB), meshes (ME) and materials (MA) are followed by DATA blocks with their arrays; DNA1 and ENDB come last.',
      'Diske yazılmış Blender belleği olarak: bir başlık, ardından her biri bir blok başlığı ve bir ya da daha çok C yapısının kopyası olan dosya blokları. Nesne (OB), ağ (ME) ve malzeme (MA) gibi veri bloklarının ardından dizilerini taşıyan DATA blokları gelir; en sonda DNA1 ve ENDB bulunur.',
    ),
  },
  {
    q: t('What is the DNA1 block?', 'DNA1 bloğu nedir?'),
    a: t(
      'The SDNA: every field name, type, type size and struct layout of the Blender version that saved the file. Each block header points into it by struct index, so newer and older versions can read fields they know and skip the rest.',
      'SDNA: dosyayı kaydeden Blender sürümünün her alan adı, türü, tür boyutu ve yapı düzeni. Her blok başlığı yapı diziniyle buna işaret eder; böylece yeni ve eski sürümler bildikleri alanları okuyup gerisini atlayabilir.',
    ),
  },
  {
    q: t('Why does the header start BLENDER17 in new files?', 'Yeni dosyalarda başlık neden BLENDER17 ile başlıyor?'),
    a: t(
      'Blender 5.0 introduced a 17-byte header, "BLENDER17-01v" and a 4-digit version, with 32-byte block headers and 64-bit lengths. Older files have a 12-byte header such as BLENDER-v300, where - or _ is the pointer size and v or V the byte order.',
      'Blender 5.0, 32 byte’lık blok başlıkları ve 64 bit uzunluklarla 17 byte’lık bir başlık ("BLENDER17-01v" ve 4 haneli sürüm) getirdi. Eski dosyalarda BLENDER-v300 gibi 12 byte’lık başlık vardır; - ya da _ işaretçi boyutunu, v ya da V bayt sırasını gösterir.',
    ),
  },
  {
    q: t('Can I open a compressed .blend file here?', 'Sıkıştırılmış bir .blend dosyasını burada açabilir miyim?'),
    a: t(
      'Yes. With "Compress" turned on, Blender writes the whole file as zstd (28 B5 2F FD), or as gzip (1F 8B) in versions before 3.0. A zstd file is unpacked as you open it. A gzip file opens as gzip: press Open in the Contents tab to see the blocks. Both work up to 64 MB unpacked. For a larger file, save it again with compression off.',
      'Evet. "Compress" açıkken Blender bütün dosyayı zstd (28 B5 2F FD), 3.0’dan önceki sürümlerde gzip (1F 8B) olarak yazar. zstd dosyası açılırken kendiliğinden çözülür. gzip dosyası gzip olarak açılır: blokları görmek için İçerik sekmesinde Aç düğmesine basın. İkisi de açılınca en çok 64 MB olan dosyalarda çalışır. Daha büyük bir dosyayı sıkıştırmayı kapatıp yeniden kaydedin.',
    ),
  },
  {
    q: t('What is the Blender file format (.blend)?', 'Blender dosya formatı (.blend) nedir?'),
    a: t(
      '.blend is Blender’s native binary file format. One .blend file holds the whole project: scenes, objects, meshes, materials, animation, the window layout and, when packed, images and sounds. It is a copy of Blender’s in-memory C structs plus a DNA1 block that describes their layout. Other programs rarely read it directly; they import an FBX, OBJ or glTF exported from Blender instead.',
      '.blend, Blender’ın yerel ikili dosya biçimidir. Tek bir .blend dosyası tüm projeyi tutar: sahneler, nesneler, mesh’ler, malzemeler, animasyon, pencere düzeni ve paketlendiyse görüntüler ile sesler. Blender’ın bellekteki C yapılarının bir kopyası ve bunların düzenini tanımlayan bir DNA1 bloğundan oluşur. Diğer programlar onu nadiren doğrudan okur; bunun yerine Blender’dan dışa aktarılmış bir FBX, OBJ ya da glTF dosyasını içe aktarır.',
    ),
  },
  {
    q: t('What is a .blend1 file?', '.blend1 dosyası nedir?'),
    a: t(
      'A backup of the previous save. When Blender saves over file.blend, it first renames the old copy to file.blend1. The Save Versions preference, 1 by default, sets how many backups are kept: .blend1, .blend2 and so on. Blender opens a .blend1 directly, or you can rename it to .blend.',
      'Bir önceki kaydın yedeğidir. Blender file.blend üzerine kaydederken önce eski kopyanın adını file.blend1 yapar. Varsayılanı 1 olan Save Versions tercihi kaç yedek tutulacağını belirler: .blend1, .blend2 ve devamı. Blender bir .blend1 dosyasını doğrudan açar; adını .blend olarak da değiştirebilirsiniz.',
    ),
  },
  {
    q: t('What does a .blend block header contain?', 'Bir .blend blok başlığında ne vardır?'),
    a: t(
      'Five fields: a 4-character code (such as OB, ME, DATA or DNA1), the data length, the old memory address, the SDNA struct index and the number of structs. After a 12-byte file header they come in that order, in 20 bytes with 4-byte pointers or 24 bytes with 8-byte pointers. After a 17-byte file header the block header is 32 bytes: code, SDNA index, old address, then a 64-bit length and a 64-bit count. A block with the code ENDB marks the end of the file.',
      'Beş alan: 4 karakterlik bir kod (OB, ME, DATA ya da DNA1 gibi), veri uzunluğu, eski bellek adresi, SDNA yapı indeksi ve yapı sayısı. 12 byte’lık dosya başlığından sonra bu sırayla gelirler; 4 byte’lık işaretçilerle 20, 8 byte’lık işaretçilerle 24 byte tutarlar. 17 byte’lık dosya başlığından sonra blok başlığı 32 byte’tır: kod, SDNA indeksi, eski adres, ardından 64 bit uzunluk ve 64 bit sayı. ENDB kodlu bir blok dosyanın sonunu gösterir.',
    ),
  },
];
