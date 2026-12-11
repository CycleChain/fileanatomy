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
      'Blender 4.1 introduced a 17-byte header, "BLENDER17-01v" and a 4-digit version, with 32-byte block headers and 64-bit lengths. Older files have a 12-byte header such as BLENDER-v300, where - or _ is the pointer size and v or V the byte order.',
      'Blender 4.1, 32 byte’lık blok başlıkları ve 64 bit uzunluklarla 17 byte’lık bir başlık ("BLENDER17-01v" ve 4 haneli sürüm) getirdi. Eski dosyalarda BLENDER-v300 gibi 12 byte’lık başlık vardır; - ya da _ işaretçi boyutunu, v ya da V bayt sırasını gösterir.',
    ),
  },
  {
    q: t('Why can’t this .blend file be read here?', 'Bu .blend dosyası burada neden okunamıyor?'),
    a: t(
      'It is probably compressed: with "Compress" turned on, Blender writes the whole file as zstd (28 B5 2F FD), or gzip in versions before 3.0. Save it again with compression off to see its blocks.',
      'Büyük olasılıkla sıkıştırılmıştır: "Compress" açıkken Blender bütün dosyayı zstd (28 B5 2F FD), 3.0’dan önceki sürümlerde gzip olarak yazar. Bloklarını görmek için sıkıştırmayı kapatıp yeniden kaydedin.',
    ),
  },
];
