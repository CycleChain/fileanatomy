import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .pud file?', '.pud dosyası nedir?'),
    a: t(
      'A map file of Blizzard’s Warcraft II and its Beyond the Dark Portal expansion, written by the game’s map editor. It holds the terrain tiles, the players, their races and starting resources, and the units placed on the map. There is no official specification, and the layout is known from community documents and open-source engines such as Wargus.',
      'Blizzard’ın Warcraft II oyununa ve Beyond the Dark Portal genişleme paketine ait, oyunun harita editörünün yazdığı harita dosyası. Arazi karolarını, oyuncuları, ırklarını ve başlangıç kaynaklarını, haritaya yerleştirilen birimleri tutar. Resmî bir belirtimi yoktur; düzeni topluluk belgelerinden ve Wargus gibi açık kaynak motorlardan bilinir.',
    ),
  },
  {
    q: t('How is a PUD file laid out?', 'PUD dosyası nasıl düzenlenir?'),
    a: t(
      'As a chain of sections. Each starts with a 4-character name such as TYPE, DIM or UNIT and a 32-bit little-endian length, followed by that many bytes of data. A reader walks the chain by adding 8 plus the length to its position, so it can skip sections it does not know. In the sample the first section is TYPE, 16 bytes long, and the last is UNIT with two 8-byte records.',
      'Bölümlerden oluşan bir zincir olarak. Her bölüm TYPE, DIM ya da UNIT gibi 4 karakterlik bir ad ve 32 bit little-endian bir uzunlukla başlar, ardından o kadar byte veri gelir. Okuyucu konumuna 8 artı uzunluğu ekleyerek zinciri izler; böylece tanımadığı bölümleri atlayabilir. Örnekte ilk bölüm 16 byte’lık TYPE, sonuncusu iki 8 byte’lık kayıtlı UNIT’tir.',
    ),
  },
  {
    q: t('How do I recognise a Warcraft II map file?', 'Bir Warcraft II harita dosyası nasıl tanınır?'),
    a: t(
      'It begins with the section name TYPE, a length (16 in maps from the editor), and the text WAR2 MAP padded with NULs to 10 bytes, so the bytes at offset 8 read “WAR2 MAP”. Two undocumented bytes and a 32-bit ID tag follow, which multiplayer games compare so every player loads the same map.',
      'TYPE bölüm adıyla, bir uzunlukla (editörün yazdığı haritalarda 16) ve NUL ile 10 byte’a doldurulmuş WAR2 MAP metniyle başlar; yani 8. ofsetteki byte’lar “WAR2 MAP” okunur. Ardından belgelenmemiş iki byte ve çok oyunculu oyunlarda her oyuncunun aynı haritayı yüklediğini denetlemek için karşılaştırılan 32 bitlik bir kimlik etiketi gelir.',
    ),
  },
  {
    q: t('Where are the map size and terrain stored?', 'Harita boyutu ve arazi nerede saklanır?'),
    a: t(
      'DIM holds the width and height in tiles as two 16-bit words; Warcraft II maps are 32, 64, 96 or 128 tiles across. ERA, or the optional ERAX in game version 1.33, picks the tileset: 0 forest, 1 winter, 2 wasteland, 3 swamp. MTXM then stores one 16-bit tile number per tile, row by row, so the sample’s 32 by 32 map has a 2048-byte MTXM.',
      'DIM, genişliği ve yüksekliği karo cinsinden iki 16 bitlik word olarak tutar; Warcraft II haritaları 32, 64, 96 ya da 128 karo genişliğindedir. ERA, oyunun 1.33 sürümünde varsa ERAX, karo setini seçer: 0 orman, 1 kış, 2 çorak arazi, 3 bataklık. MTXM ardından her karo için satır satır 16 bitlik bir karo numarası saklar; bu yüzden örneğin 32’ye 32 haritasında MTXM 2048 byte’tır.',
    ),
  },
  {
    q: t('How are units stored in a PUD map?', 'PUD haritasında birimler nasıl saklanır?'),
    a: t(
      'In the UNIT section, 8 bytes per unit: X and Y in tiles (16-bit each), the unit type byte, the owner’s player slot and a 16-bit value. For a gold mine (0x5C), oil patch (0x5D) or oil well (0x56, 0x57) the value times 2500 is the amount it holds; start locations are units too, 0x5E for humans and 0x5F for orcs. The sample places a human start at (4, 4) and a gold mine with 10000 gold at (26, 26).',
      'UNIT bölümünde, birim başına 8 byte: karo cinsinden X ve Y (her biri 16 bit), birim türü byte’ı, sahibin oyuncu yuvası ve 16 bitlik bir değer. Altın madeni (0x5C), petrol alanı (0x5D) ya da petrol kuyusunda (0x56, 0x57) değerin 2500 katı içerdiği miktardır; başlangıç noktaları da birimdir, insanlar için 0x5E, orklar için 0x5F. Örnek (4, 4) konumuna bir insan başlangıç noktası, (26, 26) konumuna 10000 altınlık bir altın madeni yerleştirir.',
    ),
  },
];
