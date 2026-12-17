import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is the difference between an IWAD and a PWAD?', 'IWAD ile PWAD arasındaki fark nedir?'),
    a: t(
      'Only the first four bytes differ. IWAD ("internal WAD") marks the complete data file a game ships with; the engine loads it first. PWAD ("patch WAD") marks an add-on whose lumps are loaded after it and replace lumps of the same name, which is how user-made maps and mods work. Both use the same 12-byte header and the same directory.',
      'Yalnızca ilk dört byte farklıdır. IWAD ("dahili WAD") oyunla gelen eksiksiz veri dosyasını işaretler; motor onu önce yükler. PWAD ("yama WAD") lump’ları ondan sonra yüklenen ve aynı adlı lump’ların yerine geçen bir eklentiyi işaretler; kullanıcı yapımı haritalar ve modlar böyle çalışır. İkisi de aynı 12 byte’lık başlığı ve aynı dizini kullanır.',
    ),
  },
  {
    q: t('How is a WAD file laid out?', 'Bir WAD dosyası nasıl düzenlenir?'),
    a: t(
      'A 12-byte header holds the identification ("IWAD" or "PWAD"), the lump count and the directory offset, both 32-bit little-endian. The lumps follow, as plain blocks with no headers of their own. The directory is a table of 16-byte entries: a 32-bit offset, a 32-bit size and an 8-byte name padded with NUL bytes. In the sample the directory starts at 0xFA, after six lumps.',
      '12 byte’lık başlık tanımlamayı ("IWAD" ya da "PWAD"), lump sayısını ve dizin ofsetini taşır; ikisi de 32 bit little-endian’dır. Ardından kendi başlıkları olmayan düz bloklar olarak lump’lar gelir. Dizin 16 byte’lık girdilerden oluşan bir tablodur: 32 bit ofset, 32 bit boyut ve NUL byte’larıyla doldurulmuş 8 byte’lık ad. Örnekte dizin altı lump’ın ardından 0xFA’da başlar.',
    ),
  },
  {
    q: t('Why do some WAD lumps have a size of 0?', 'Bazı WAD lump’larının boyutu neden 0?'),
    a: t(
      'They are markers. A map starts with an empty lump named after it, such as MAP01 or E1M1, followed in a fixed order by THINGS, LINEDEFS, SIDEDEFS, VERTEXES, SEGS, SSECTORS, NODES, SECTORS, REJECT and BLOCKMAP. Pairs such as S_START and S_END or F_START and F_END enclose sprites and flats. The engine finds these groups by name and position in the directory, not by any data in the marker.',
      'Bunlar işaretçidir. Bir harita kendi adını taşıyan boş bir lump ile başlar, örneğin MAP01 ya da E1M1; ardından sabit bir sırayla THINGS, LINEDEFS, SIDEDEFS, VERTEXES, SEGS, SSECTORS, NODES, SECTORS, REJECT ve BLOCKMAP gelir. S_START ile S_END ya da F_START ile F_END gibi çiftler sprite’ları ve flat’leri çevreler. Motor bu grupları işaretçideki bir veriyle değil, dizindeki ad ve konumla bulur.',
    ),
  },
  {
    q: t('What is in the THINGS, LINEDEFS and VERTEXES lumps?', 'THINGS, LINEDEFS ve VERTEXES lump’larında ne var?'),
    a: t(
      'Fixed-size records of little-endian 16-bit values. A VERTEXES record is 4 bytes: X and Y. A LINEDEFS record is 14 bytes: start and end vertex, flags, special, sector tag, right and left sidedef (0xFFFF for none). A THINGS record is 10 bytes: X, Y, angle, type number and flags whose low bits choose the skill levels. Hexen-format maps, recognised by a BEHAVIOR lump, use longer records.',
      'Little-endian 16 bitlik değerlerden oluşan sabit boyutlu kayıtlar. Bir VERTEXES kaydı 4 byte’tır: X ve Y. Bir LINEDEFS kaydı 14 byte’tır: başlangıç ve bitiş köşesi, bayraklar, özel eylem, sektör etiketi, sağ ve sol yan tanımı (yoksa 0xFFFF). Bir THINGS kaydı 10 byte’tır: X, Y, açı, tür numarası ve alt bitleri zorluk seviyelerini seçen bayraklar. BEHAVIOR lump’ından tanınan Hexen biçimli haritalar daha uzun kayıtlar kullanır.',
    ),
  },
  {
    q: t('What does the PLAYPAL lump hold?', 'PLAYPAL lump’ı ne taşır?'),
    a: t(
      'Palettes of 256 colours, each colour three bytes of red, green and blue, so 768 bytes per palette. The graphics store palette indexes, not colours. A full game data file usually has 14 palettes: the normal one plus red, yellow and green tints the engine switches to for damage, item pickups and the radiation suit.',
      'Her biri 256 renkten oluşan paletler; her renk kırmızı, yeşil ve mavi için üç byte’tır, yani palet başına 768 byte. Grafikler renk değil palet dizini saklar. Eksiksiz bir oyun veri dosyasında genellikle 14 palet bulunur: normal palet ile motorun hasar, eşya alma ve radyasyon giysisi için geçtiği kırmızı, sarı ve yeşil tonlu paletler.',
    ),
  },
  {
    q: t('How big are DOOM.WAD and DOOM2.WAD?', 'DOOM.WAD ve DOOM2.WAD ne kadar büyük?'),
    a: t(
      'For the final 1.9 releases: the shareware DOOM1.WAD is 4,196,020 bytes, The Ultimate Doom DOOM.WAD is 12,408,292 bytes and DOOM2.WAD is 14,604,584 bytes. A different size usually means a different version or a modified file. A WAD with no gaps between lumps is exactly the 12-byte header, plus the lump data, plus 16 bytes per directory entry.',
      'Son 1.9 sürümleri için: shareware DOOM1.WAD 4.196.020 byte, The Ultimate Doom DOOM.WAD 12.408.292 byte, DOOM2.WAD ise 14.604.584 byte’tır. Farklı bir boyut genellikle başka bir sürüm ya da değiştirilmiş bir dosya demektir. Lump’lar arasında boşluk olmayan bir WAD tam olarak 12 byte’lık başlık, lump verisi ve dizin girdisi başına 16 byte’ın toplamıdır.',
    ),
  },
  {
    q: t('Is a WAD file compressed?', 'WAD dosyası sıkıştırılmış mı?'),
    a: t(
      'No: a Doom WAD is a plain container, and each lump is stored as raw bytes at the offset its directory entry gives. The lumps use Doom’s own uncompressed formats. A flat (floor or ceiling texture) is 64 × 64 palette indexes, 4096 bytes. A picture starts with 16-bit width, height, left offset and top offset, followed by one 32-bit offset per column.',
      'Hayır: Doom WAD’ı düz bir kapsayıcıdır; her lump, dizin girdisinin verdiği ofsette ham byte’lar olarak saklanır. Lump’lar Doom’un kendi sıkıştırılmamış formatlarını kullanır. Bir flat (zemin ya da tavan dokusu) 64 × 64 palet dizinidir, 4096 byte. Bir resim 16 bitlik genişlik, yükseklik, sol ofset ve üst ofsetle başlar; ardından her sütun için 32 bitlik bir ofset gelir.',
    ),
  },
  {
    q: t('Are Quake and Half-Life WAD files the same format?', 'Quake ve Half-Life WAD dosyaları aynı formatta mı?'),
    a: t(
      'No: they are texture archives with their own magic, WAD2 for Quake and WAD3 for Half-Life. The 12-byte header has the same layout (magic, lump count, directory offset), but each directory entry is 32 bytes: offset, stored size, full size, a type byte, a compression byte, 2 padding bytes and a 16-byte name. This page maps only Doom-style IWAD and PWAD files.',
      'Hayır: bunlar kendi sihirli sayıları olan doku arşivleridir; Quake için WAD2, Half-Life için WAD3. 12 byte’lık başlık aynı düzendedir (sihirli sayı, lump sayısı, dizin ofseti), ama her dizin girdisi 32 byte’tır: ofset, saklanan boyut, tam boyut, bir tür byte’ı, bir sıkıştırma byte’ı, 2 dolgu byte’ı ve 16 byte’lık ad. Bu sayfa yalnızca Doom tarzı IWAD ve PWAD dosyalarını eşler.',
    ),
  },
];
