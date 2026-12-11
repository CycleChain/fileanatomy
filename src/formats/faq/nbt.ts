import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an NBT file?', 'NBT dosyası nedir?'),
    a: t(
      'NBT (Named Binary Tag) is the binary tree format Minecraft uses for saved data: level.dat, player files, structure .nbt files and the chunks inside region files. Every value is a tag with a type byte, a name and a payload, and compound tags nest other tags, much like a JSON object.',
      'NBT (Named Binary Tag), Minecraft’ın kayıtlı veriler için kullandığı ikili ağaç formatıdır: level.dat, oyuncu dosyaları, yapı .nbt dosyaları ve bölge dosyalarının içindeki chunk’lar. Her değer tür byte’ı, adı ve yükü olan bir etikettir; compound etiketleri JSON nesnesi gibi başka etiketleri iç içe tutar.',
    ),
  },
  {
    q: t('How is a tag laid out in bytes?', 'Bir etiket byte’larda nasıl düzenlenir?'),
    a: t(
      'One type byte (1 to 12), an unsigned 16-bit big-endian name length, the name in modified UTF-8, then the payload. A compound lists named tags until a single zero byte, TAG_End. The sample starts 0A 00 00: a TAG_Compound root with an empty name, then 0A 00 04 "Data" opens the first child compound.',
      'Bir tür byte’ı (1 ile 12 arası), işaretsiz 16 bit big-endian ad uzunluğu, değiştirilmiş UTF-8 ile ad, ardından yük. Bir compound, tek bir sıfır byte’a, TAG_End’e kadar adlı etiketleri sıralar. Örnek 0A 00 00 ile başlar: adı boş bir TAG_Compound kökü; ardından 0A 00 04 "Data" ilk alt compound’u açar.',
    ),
  },
  {
    q: t('Why does my level.dat start with 1F 8B?', 'level.dat dosyam neden 1F 8B ile başlıyor?'),
    a: t(
      'Java edition writes level.dat, player .dat files and structure .nbt files gzip-compressed, and 1F 8B is the gzip magic. Decompress the file first; the NBT inside starts 0A, a root TAG_Compound. Chunks in .mca region files are zlib-compressed instead, and Bedrock edition writes uncompressed little-endian NBT.',
      'Java sürümü level.dat, oyuncu .dat dosyalarını ve yapı .nbt dosyalarını gzip ile sıkıştırarak yazar; 1F 8B gzip sihirli sayısıdır. Önce dosyanın sıkıştırmasını çözün; içindeki NBT 0A ile, bir TAG_Compound kökle başlar. .mca bölge dosyalarındaki chunk’lar ise zlib ile sıkıştırılır; Bedrock sürümü sıkıştırılmamış little-endian NBT yazar.',
    ),
  },
  {
    q: t('What is the difference between a list and a compound?', 'Liste ile compound arasındaki fark nedir?'),
    a: t(
      'A TAG_List holds unnamed elements of one type: an element type byte and a signed 32-bit count, then the payloads back to back, as in the sample’s Pos list of three doubles. A TAG_Compound holds named tags of any type and ends with TAG_End, so its size is only known after reading it.',
      'TAG_List tek türden adsız öğeler tutar: bir öğe türü byte’ı ve işaretli 32 bit sayı, ardından yükler art arda gelir; örnekteki üç double’lık Pos listesi gibi. TAG_Compound her türden adlı etiket tutar ve TAG_End ile biter; bu yüzden boyutu ancak okununca bilinir.',
    ),
  },
  {
    q: t('Is NBT big-endian or little-endian?', 'NBT big-endian mı little-endian mı?'),
    a: t(
      'Java edition NBT is big-endian: name lengths, integers, floats and counts are stored most significant byte first. Bedrock edition stores the same tags little-endian, and its network form uses variable-length integers, so a Java reader cannot open Bedrock files without switching byte order.',
      'Java sürümü NBT’si big-endian’dır: ad uzunlukları, tamsayılar, kayan noktalı sayılar ve sayılar en anlamlı byte önce saklanır. Bedrock sürümü aynı etiketleri little-endian saklar, ağ biçimi ise değişken uzunluklu tamsayılar kullanır; bu yüzden bir Java okuyucusu byte sırasını değiştirmeden Bedrock dosyalarını açamaz.',
    ),
  },
];
