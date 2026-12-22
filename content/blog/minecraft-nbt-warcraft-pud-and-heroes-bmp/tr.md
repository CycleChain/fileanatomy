---
title: Oyun verisi: Minecraft NBT, Warcraft II PUD, Heroes BMP
description: Minecraft'ın adlı ikili etiketleri, bölümlerden kurulu bir Warcraft II haritası ve 6 byte'lık başlıklı Heroes II görüntüsü; Windows BMP ve RIFF ile.
date: 2026-12-11
updated: 2026-12-22
tags: nbt, minecraft, pud, warcraft ii, heroes of might and magic, bmp, riff, oyun dosyaları
formats: nbt, pud, homm2bmp, bmp, wav
---

Her oyun dosyası arşiv değildir. Tek bir işi olan küçük dosyalar da vardır: bir dünya, bir harita, bir resim. Bu üçü, sıradaki byte'ların anlamını söylemenin üç yolunu gösterir.

Minecraft'ın [NBT](/tr/nbt/) dosyası her değere bir ad verir ve türünü belirtir. Warcraft II'nin [PUD](/tr/pud/) haritası, her biri 4 karakterlik bir ad ve bir uzunluk taşıyan bölümlerden oluşan bir zincirdir. Heroes of Might and Magic II'nin [BMP](/tr/homm2bmp/) görüntüsünde 6 byte'lık bir başlık vardır, başka hiçbir şey yoktur. Örnekler 310, 7.512 ve 38 byte'tır; hepsi bu proje için yazıldı.

## NBT: her değerin bir türü ve bir adı var

Bir NBT etiketi bir tür byte'ı, 16 bitlik ad uzunluğu, ad ve ardından yükten oluşur. Java sürümü bu örnekteki gibi her sayıyı [big-endian](/tr/glossary/endianness/) saklar; Bedrock sürümü aynı etiketleri little-endian yazar. Dosya tek bir kök etikettir ve bu etiket her zaman bir compound'dur (tür 10).

```
00000000: 0a00 000a 0004 4461 7461 0800 094c 6576  ......Data...Lev
00000010: 656c 4e61 6d65 000b 6865 6c6c 6f20 776f  elName..hello wo
00000020: 726c 6403 0007 7665 7273 696f 6e00 004a  rld...version..J
```

| Ofset | Byte'lar | Anlamı |
|---|---|---|
| 0 | `0A 00 00` | Adı boş olan kök `TAG_Compound` |
| 3 | `0A 00 04` | `Data` adlı `TAG_Compound` (4 byte) |
| 10 | `08 00 09` | `LevelName` adlı `TAG_String` |
| 22 | `00 0B` | Dizgi uzunluğu 11: `hello world` |
| 35 | `03 00 07` | `version` adlı `TAG_Int` |
| 45 | `00 00 4A BD` | 19133 |

Dizginin [null sonlandırıcısı](/tr/glossary/null-terminator/) yoktur: uzunluğu önden gelir. Yükün boyutunu tür byte'ı belirler: `TAG_Byte` için 1, `TAG_Short` için 2, `TAG_Int` için 4, `TAG_Long` için 8 byte.

13 tür numarasından 0 `TAG_End`, 1-6 sayılar, 7, 11 ve 12 diziler, 8 dizgi, 9 liste, 10 compound'dur.

## Listeler adları atar, End compound'u kapatır

Bir liste tek bir öğe türü ve bir sayı belirtir; bu yüzden öğelerinin ne tür byte'ı ne de adı olur. 200. ofsetteki `Pos` listesi şöyle:

```
000000c0: ffff ffff ffff fffb 0900 0350 6f73 0600  ...........Pos..
000000d0: 0000 033f e000 0000 0000 0040 5000 0000  ...?.......@P...
000000e0: 0000 00c0 2880 0000 0000 0009 0004 5461  ....(.........Ta
```

`Seeds` dizisinin son değerinden (−5) sonra `09` (liste), `00 03`, `Pos`, öğe türü `06` (`TAG_Double`) ve 32 bitlik 3 sayısı gelir. Sonra 24 byte'lık üç double: 0,5; 64 ve −12,25.

Compound'un sayısı yoktur. Bir `TAG_End`'e, yani tek bir sıfır byte'a kadar etiket tutar. Örnekte üç düzey iç içe geçer: `Inventory` listesinin tek öğesi, `Data` ve kök. Bu yüzden dosya üç sıfırla biter:

```
00000130: 6f6e 6500 0000                           one...
```

`one`, `example:stone` dizgisini kapatır. 307, 308 ve 309. ofsetlerdeki sıfırlar üç compound'u kapatır. Compound'un boyutu hiçbir yerde yazmaz; onu atlamak için tüm alt etiketlerini dolaşmak gerekir. Java sürümü dünyasının `level.dat` dosyası [gzip](/tr/gzip/) ile sıkıştırılmıştır; bu yüzden `0A` ile değil `1F 8B` ile başlar. Bu sitede gzip olarak açılır; İçerik sekmesindeki Aç düğmesi NBT'yi gösterir. Bedrock sürümünde sıkıştırılmamıştır, ama `0A`'dan önce sürüm ve uzunluk tutan 8 byte gelir. Chunk'lar da NBT'dir: [bölge dosyasının içi](/tr/blog/inside-a-minecraft-region-file/).

## PUD: adlı bölümlerden bir zincir

Warcraft II haritasının dosya başlığı yoktur, yalnızca bölümleri vardır: 4 karakterlik bir ad, 32 bit little-endian bir uzunluk, ardından o kadar byte. Adlar bir [FourCC](/tr/glossary/fourcc/) gibi çalışır. Kısa adlar `VER ` ve `DIM ` örneklerinde olduğu gibi bir boşlukla biter.

```
00000000: 5459 5045 1000 0000 5741 5232 204d 4150  TYPE....WAR2 MAP
00000010: 0000 0aff 2a3b 4c5d 5645 5220 0200 0000  ....*;L]VER ....
00000020: 1100 4445 5343 2000 0000 5379 6e74 6865  ..DESC ...Synthe
```

| Ofset | Bölüm | Uzunluk | İçerik |
|---|---|---|---|
| 0 | `TYPE` | 16 | 10 byte'a doldurulmuş `WAR2 MAP`, `0A FF`, kimlik etiketi `0x5D4C3B2A` |
| 24 | `VER ` | 2 | 17, asıl oyun; genişleme paketi 19 yazar |
| 34 | `DESC` | 32 | `Synthetic 32x32 test map` |
| 74 | `OWNR` | 16 | Oyuncu yuvası başına bir denetleyici byte'ı |
| 98 | `ERA ` | 2 | 0, orman |
| 108 | `DIM ` | 4 | 32 × 32 karo |

NBT türünün aksine bölüm adı içerideki düzen hakkında hiçbir şey söylemez: okuyucu `DIM ` bölümünün iki 16 bitlik word tuttuğunu bilmek zorundadır.

## On altı yuva, ardından karo haritası

Oyuncu başına tutulan bölümlerin hepsinde 16 girdi vardır: 1-8 arası oyuncular, kullanılmayan yedi yuva ve en sonda tarafsız oyuncu. `OWNR`, `05 04 03` ile başlar: insan oyuncu, bilgisayar, kimse. 120. ofsetteki `SIDE` ırkları tutar:

```
00000080: 0001 0000 0000 0000 0000 0000 0000 0002  ................
00000090: 5347 4c44 2000 0000 d007 d007 0000 0000  SGLD ...........
```

Birinci oyuncu insan (0), ikinci oyuncu ork (1), son yuva tarafsızdır (2). `SGLD` başlangıç altınını 16 word olarak tutar: `D0 07`, birinci ve ikinci oyuncu için 2000 eder, diğer yuvalarda 0 vardır. `SLBR` ve `SOIL` bu iki oyuncuya 1000 kereste ve 500 petrol verir.

288. ofsetteki `MTXM` karo haritasıdır: 2.048 byte; 32 × 32 karonun her biri için satır satır bir 16 bitlik karo numarası. `SQM `, `OILM` ve `REGM` aynı ızgarayı hareket bayrakları, petrol ve bölgelerle tekrarlar. Son bölüm birimleri yerleştirir:

```
00001d40: 554e 4954 1000 0000 0400 0400 5e00 0000  UNIT........^...
00001d50: 1a00 1a00 5c0f 0400                      ....\...
```

Her birim 8 byte'tır: X ve Y, bir tür, bir sahip ve 16 bitlik bir değer. (4, 4) konumundaki `5E`, 1. oyuncunun insan başlangıç noktasıdır. (26, 26) konumundaki `5C`, 15 numaralı yuvanın, yani tarafsız oyuncunun altın madenidir. Değeri 4'tür: 4 × 2500 = 10000 altın. Dosya orada, 7.512 byte'ta biter; sonu başka hiçbir şey işaretlemez.

## Heroes II BMP: altı byte, sonra pikseller

Heroes II görüntüleri oyunun [AGG arşivinde](/tr/agg/) `.bmp` uzantısıyla durur ama Windows bitmap'i değildir:

```
00000000: 2100 0800 0400 0202 0000 0000 0000 0201  !...............
00000010: 0200 0000 0000 0201 0102 0000 0000 0202  ................
00000020: 0202 0200 0000                           ......
```

Üç little-endian word: [`21 00`](/tr/magic/21-00/) sihirli sayısı, genişlik 8 ve yükseklik 4. Ardından küçük bir ok çizen 32 piksel byte'ı gelir, en üst satır önce. Bu biçimde saklanan görüntüler oyunun siyah beyaz imleçleridir; [fheroes2](https://github.com/ihhub/fheroes2) motoru her byte'ı bir kod olarak okur: `01` beyaz, `02` siyah, diğer her değer saydam. Palet ayrı bir girdidedir. Boyut tam olarak 6 + 8 × 4 = 38 olmalıdır; tek gerçek denetim budur.

## Windows BMP ve RIFF karşısında

Windows [BMP](/tr/bmp/), 5 × 3 boyutunda 8 bitlik bir görüntü için çok daha uzun bir başlık ister:

```
00000000: 424d 5e00 0000 0000 0000 4600 0000 2800  BM^.......F...(.
00000010: 0000 0500 0000 0300 0000 0100 0800 0000  ................
```

[`BM`](/tr/magic/42-4d/), dosya boyutu 94, piksel ofseti 70, ardından genişliği 5, yüksekliği 3, düzlemi 1 ve bit sayısı 8 olan 40 byte'lık bilgi başlığı. Sonra 4 girdilik bir palet gelir. 5 byte'lık her satır 8 byte'a doldurulur; pozitif yükseklik en alt satırı öne koyar.

PUD bölümleri en çok [RIFF](/tr/glossary/riff/) [chunk'larına](/tr/glossary/chunk/) benzer. Bir [WAV](/tr/wav/) dosyası şöyle açılır:

```
00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
```

Ad ve uzunluk düzeni aynıdır, ama RIFF bir dış chunk ekler: [`RIFF`](/tr/magic/52-49-46-46/), ondan sonra gelen her şeyin boyutu (892) ve `WAVE` biçim türü. Ayrıca boyutu tek sayı olan chunk'ları çift uzunluğa doldurur. PUD'da sarmalayıcı yoktur: imza ilk bölümün kendisidir, zinciri de dosyanın sonu bitirir.

| | NBT | PUD | Heroes II BMP | Windows BMP | RIFF |
|---|---|---|---|---|---|
| Byte sırası | big-endian (Java), little-endian (Bedrock) | little-endian | little-endian | little-endian | little-endian |
| Yapı | adlı etiketlerden ağaç | düz bölüm zinciri | 6 byte'lık başlık, pikseller | sabit başlıklar, palet, pikseller | iç içe chunk'lar |
| Bir parçanın boyutu | türden çıkar ya da dolaşılır | uzunluk alanı | genişlik × yükseklik | başlık alanları | uzunluk alanı |

## Sık sorulan sorular

### NBT örneğinin sonunda neden üç sıfır byte var?

Son etiket üç compound'un içindedir: bir `Inventory` öğesi, `Data` ve kök. Her biri `00` olan bir `TAG_End` byte'ıyla kapanır.

### PUD dosyası bir RIFF dosyası mı?

Hayır. Bölümler RIFF chunk düzenini paylaşır ama `RIFF` başlığı, toplam boyut ve biçim türü yoktur. Dosya `TYPE` ve `WAR2 MAP` metniyle başlar.

### Okuyucu tanımadığı bir PUD bölümünü nasıl atlar?

Addan sonraki 4 byte'lık uzunluğu okur ve o kadar ileri atlar. Bu yüzden yalnızca `ERA ` bölümünü tanıyan bir okuyucu, oyunun 1.33 sürümünün `ERA ` yerine okuduğu isteğe bağlı karo seti bölümü `ERAX`'in üzerinden de geçebilir.
