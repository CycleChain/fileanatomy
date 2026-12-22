import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is an NBT file?', 'NBT dosyası nedir?'),
    a: t(
      'NBT (Named Binary Tag) is the binary tree format Minecraft uses for saved data: level.dat, player files, structure files and the chunks inside region files. Every value is a tag with a type byte, a name and a payload, and compound tags nest other tags, much like a JSON object.',
      'NBT (Named Binary Tag), Minecraft’ın kayıtlı veriler için kullandığı ikili ağaç formatıdır: level.dat, oyuncu dosyaları, yapı dosyaları ve bölge dosyalarının içindeki chunk’lar. Her değer tür byte’ı, adı ve yükü olan bir etikettir; compound etiketleri JSON nesnesi gibi başka etiketleri iç içe tutar.',
    ),
  },
  {
    q: t('How is a tag laid out in bytes?', 'Bir etiket byte’larda nasıl düzenlenir?'),
    a: t(
      'One type byte (1 to 12), an unsigned 16-bit name length, the name, then the payload. Java edition writes the length big-endian and the name in modified UTF-8; Bedrock edition writes little-endian and UTF-8. A compound lists named tags until a single zero byte, TAG_End. The sample starts 0A 00 00: a TAG_Compound root with an empty name, then 0A 00 04 "Data" opens the first child compound.',
      'Bir tür byte’ı (1 ile 12 arası), işaretsiz 16 bit ad uzunluğu, ad, ardından yük. Java sürümü uzunluğu big-endian, adı değiştirilmiş UTF-8 ile yazar; Bedrock sürümü little-endian ve UTF-8 kullanır. Bir compound, tek bir sıfır byte’a, TAG_End’e kadar adlı etiketleri sıralar. Örnek 0A 00 00 ile başlar: adı boş bir TAG_Compound kökü; ardından 0A 00 04 "Data" ilk alt compound’u açar.',
    ),
  },
  {
    q: t('Why does my level.dat start with 1F 8B?', 'level.dat dosyam neden 1F 8B ile başlıyor?'),
    a: t(
      'Java edition writes level.dat, player .dat files and structure .nbt files gzip-compressed, and 1F 8B is the gzip magic. This site opens such a file as gzip: press Open in the Contents tab to see the NBT inside, which starts 0A, a root TAG_Compound. Chunks in .mca region files are zlib-compressed instead, and Bedrock edition writes uncompressed little-endian NBT.',
      'Java sürümü level.dat, oyuncu .dat dosyalarını ve yapı .nbt dosyalarını gzip ile sıkıştırarak yazar; 1F 8B gzip sihirli sayısıdır. Bu site böyle bir dosyayı gzip olarak açar: içindeki NBT’yi görmek için İçerik sekmesinde Aç düğmesine basın. NBT 0A ile, bir TAG_Compound kökle başlar. .mca bölge dosyalarındaki chunk’lar ise zlib ile sıkıştırılır; Bedrock sürümü sıkıştırılmamış little-endian NBT yazar.',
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
      'Java edition NBT is big-endian: name lengths, integers, floats and counts are stored most significant byte first. Bedrock edition stores the same tags little-endian, and its network form uses variable-length integers, so a Java reader cannot open Bedrock files without switching byte order. The name length 14 is 00 0E in Java edition and 0E 00 in Bedrock edition. This page reads both file forms and tells them apart by the first names; it does not read the network form.',
      'Java sürümü NBT’si big-endian’dır: ad uzunlukları, tamsayılar, kayan noktalı sayılar ve sayılar en anlamlı byte önce saklanır. Bedrock sürümü aynı etiketleri little-endian saklar, ağ biçimi ise değişken uzunluklu tamsayılar kullanır; bu yüzden bir Java okuyucusu byte sırasını değiştirmeden Bedrock dosyalarını açamaz. 14 olan bir ad uzunluğu Java sürümünde 00 0E, Bedrock sürümünde 0E 00’dır. Bu sayfa iki dosya biçimini de okur ve ilk adlara bakarak ayırt eder; ağ biçimini okumaz.',
    ),
  },
  {
    q: t('Where are the NBT files in Minecraft?', 'Minecraft’ta NBT dosyaları nerede?'),
    a: t(
      'In a Java edition world folder, level.dat holds the world settings and playerdata/<UUID>.dat holds each player’s inventory and position. The data folder holds map items and other saved state as .dat files. Structures saved with a structure block go to generated/minecraft/structures/ as .nbt files. Since the 26.1 snapshots the player files are in players/data and the structures in generated/minecraft/structure. All of these are gzip-compressed NBT. The chunks in .mca region files are NBT too, each one compressed on its own, by default with zlib. servers.dat in the game folder, the multiplayer server list, is uncompressed NBT. A Bedrock edition world has a level.dat too, in uncompressed little-endian NBT, and exported structures are .mcstructure files.',
      'Java sürümünün dünya klasöründe level.dat dünya ayarlarını, playerdata/<UUID>.dat ise her oyuncunun envanterini ve konumunu tutar. data klasörü harita eşyalarını ve diğer kayıtlı durumu .dat dosyaları olarak tutar. Yapı bloğuyla kaydedilen yapılar generated/minecraft/structures/ altına .nbt dosyaları olarak gider. 26.1 ön sürümlerinden beri oyuncu dosyaları players/data, yapılar generated/minecraft/structure klasöründedir. Bunların hepsi gzip ile sıkıştırılmış NBT’dir. .mca bölge dosyalarındaki chunk’lar da NBT’dir; her biri ayrı ayrı, varsayılan olarak zlib ile sıkıştırılır. Oyun klasöründeki çok oyunculu sunucu listesi servers.dat ise sıkıştırılmamış NBT’dir. Bedrock sürümü dünyasında da sıkıştırılmamış little-endian NBT olan bir level.dat vardır; dışa aktarılan yapılar .mcstructure dosyalarıdır.',
    ),
  },
  {
    q: t('What are the NBT tag types?', 'NBT etiket türleri nelerdir?'),
    a: t(
      'There are 13 tag type ids, 0 to 12. 0 is TAG_End, which closes a compound. 1 Byte, 2 Short, 3 Int and 4 Long are signed integers of 1, 2, 4 and 8 bytes. 5 Float and 6 Double are IEEE 754 numbers of 4 and 8 bytes. 7 Byte_Array, 11 Int_Array and 12 Long_Array are a signed 32-bit count followed by the elements. 8 String is a 16-bit length and modified UTF-8 text. 9 List and 10 Compound hold other tags. The sample uses all 13.',
      '0’dan 12’ye 13 etiket türü kimliği vardır. 0, bir compound’u kapatan TAG_End’dir. 1 Byte, 2 Short, 3 Int ve 4 Long 1, 2, 4 ve 8 byte’lık işaretli tamsayılardır. 5 Float ve 6 Double 4 ve 8 byte’lık IEEE 754 sayılardır. 7 Byte_Array, 11 Int_Array ve 12 Long_Array işaretli 32 bitlik bir sayı ve ardından öğelerdir. 8 String 16 bitlik bir uzunluk ve değiştirilmiş UTF-8 metindir. 9 List ve 10 Compound başka etiketleri tutar. Örnek 13 türün hepsini kullanır.',
    ),
  },
  {
    q: t('How do I read Minecraft NBT data?', 'Minecraft NBT verisini nasıl okurum?'),
    a: t(
      'Open the file here: every tag is shown with its type, name and value, mapped to its bytes, and the file stays in your browser. If it starts with 1F 8B, it is compressed and opens as gzip first; go to the Contents tab and press Open to see the NBT, up to 64 MB unpacked. The chunks of an .mca region file open from its Contents tab in the same way. On the command line, gzip -dc level.dat > level.nbt decompresses the file. Inside a running Java edition game, the /data get command prints the NBT of an entity, a block entity or a storage.',
      'Dosyayı burada açın: her etiket türü, adı ve değeriyle byte’larına eşlenmiş olarak gösterilir ve dosya tarayıcınızdan çıkmaz. Dosya 1F 8B ile başlıyorsa sıkıştırılmıştır ve önce gzip olarak açılır; NBT’yi görmek için İçerik sekmesine geçip Aç düğmesine basın (açılınca en çok 64 MB). .mca bölge dosyasının chunk’ları da kendi İçerik sekmesinden aynı biçimde açılır. Komut satırında gzip -dc level.dat > level.nbt dosyanın sıkıştırmasını çözer. Çalışan bir Java sürümü oyununda /data get komutu bir varlığın, bir blok varlığının ya da bir depolamanın NBT’sini yazdırır.',
    ),
  },
  {
    q: t('How do I read a Bedrock level.dat or .mcstructure file?', 'Bedrock level.dat ya da .mcstructure dosyasını nasıl okurum?'),
    a: t(
      'Open it here as it is: neither is compressed. A Bedrock level.dat has 8 bytes in front of the NBT, a version and the length of the data, both 32-bit little-endian. The sample on this page starts 0A 00 00 00 B1 00 00 00: version 10 and 177 bytes, and the root tag 0A is at offset 8. A tool that expects plain NBT must skip those 8 bytes. A .mcstructure file has no such header. It holds the size of the structure, block_indices for each block position and a palette of block names.',
      'Dosyayı olduğu gibi burada açın: ikisi de sıkıştırılmamıştır. Bedrock level.dat dosyasında NBT’nin önünde 8 byte vardır: sürüm ve verinin uzunluğu, ikisi de 32 bit little-endian. Bu sayfadaki örnek 0A 00 00 00 B1 00 00 00 ile başlar: sürüm 10 ve 177 byte; kök etiketi olan 0A 8. ofsettedir. Düz NBT bekleyen bir araç bu 8 byte’ı atlamalıdır. .mcstructure dosyasında böyle bir başlık yoktur. Yapının boyutunu, her blok konumu için block_indices değerlerini ve blok adlarından oluşan bir paleti tutar.',
    ),
  },
];
