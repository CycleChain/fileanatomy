---
title: Heaps PAK, Allegro DAT ve Gran Turismo VOL, byte byte
description: Bir motora ya da konsola bağlı üç oyun arşivi: Heaps.io'nun PAK dosya ağacı, Allegro 4'ün özellik parçalı veri dosyası ve Gran Turismo'nun GTFS birimi.
date: 2026-12-11
tags: oyun arşivleri, heaps, allegro, gran turismo, pak, dat, vol, gtfs
formats: heapspak, allegro, gtvol
---

Tek bir motora ya da konsola bağlı bir arşivin biçimini onu okuyan belirler. Heaps `.pak` dosyası, Haxe motorunun kaynak yükleyicisi için yazılmış bir dosya ağacıdır. Allegro 4 `.dat` dosyası, grabber aracının yazdığı ve her biri ad etiketleri taşıyan türlü nesnelerden oluşan bir listedir. Gran Turismo `.vol` dosyası ise 2048 byte'lık bloklara bölünmüş bir birimdir; bu, oyunun geldiği PlayStation CD'sinin veri sektörü boyutudur.

Aşağıdaki örnekler bu site için üretildi: 119 byte'lık bir [Heaps PAK](/tr/heapspak/), 115 byte'lık bir [Allegro DAT](/tr/allegro/) ve 8.192 byte'lık bir [Gran Turismo VOL](/tr/gtvol/).

## Heaps PAK: başlık, ağaç, ardından DATA

Heaps pak sayıları little-endian'dır (bkz. [byte sırası](/tr/glossary/endianness/)). [`PAK` imzası](/tr/magic/50-41-4b/) dört değil üç harftir; Quake PAK ise `PACK` ile başlar.

```
00000000: 5041 4b00 4e00 0000 2900 0000 0001 0200  PAK.N...).......
```

Sürüm 3. ofsetteki byte'tır ve değeri 0'dır. 4. ofsette başlık boyutu, 78 (`0x4E`), 8. ofsette veri boyutu, 41 (`0x29`) durur. Başlık boyutu ilk veri byte'ından önceki her şeyi sayar: bu 12 byte'ı, dosya ağacını ve 4 byte'lık `DATA` işaretçisini. Dosya 78 + 41 = 119 byte'tır.

## Dosya ağacı

Ağaç 12. ofsette kök girdiyle başlar. Her girdide 1 byte'lık ad uzunluğu, ad ve bir [bayrak](/tr/glossary/flags/) byte'ı vardır. 0. bit dizini işaretler; dizinin ardından 4 byte'lık çocuk sayısı gelir. Kökün adı boştur, bayrağı `0x01`'dir ve 2 çocuğu vardır:

```
00000010: 0000 0474 6578 7401 0100 0000 0968 656c  ...text......hel
00000020: 6c6f 2e74 7874 0000 0000 0019 0000 008d  lo.txt..........
00000030: 0853 7309 7469 6c65 732e 6269 6e00 1900  .Ss.tiles.bin...
00000040: 0000 1000 0000 f907 382d 4441 5441 4865  ........8-DATAHe
```

İlk çocuk 18. ofsetteki `text`'tir; tek çocuğu `hello.txt` olan bir dizindir. Bayrağı `0x00` olan bir dosya girdisi 4 byte'lık veri konumu, 4 byte'lık boyut ve 4 byte'lık bir [Adler-32](/tr/glossary/adler-32/) [sağlama toplamı](/tr/glossary/checksum/) saklar:

| Girdi | Ofset | Bayrak | Konum | Boyut | Adler-32 |
|---|---|---|---|---|---|
| `text/hello.txt` | 28 | `0x00` dosya | 0 | 25 | `0x7353088D` |
| `tiles.bin` | 51 | `0x00` dosya | 25 | 16 | `0x2D3807F9` |

İki sağlama toplamı da dosyaların byte'larıyla eşleşir. Bayrağın 1. biti, 32 bit konumlara sığmayan paketler için konumu 32 bit tamsayı yerine 64 bit double yapar.

## DATA ve başlıktan sayılan konumlar

`DATA`, başlık boyutunun gösterdiği 78. ofsetin hemen önünde, 74. ofsettedir. Konumlar dosyanın başından değil 78. ofsetten sayılır: 0 konumlu `hello.txt` 78. ofsette `Hello from File Anatomy!` ve bir satır sonuyla başlar, 25 konumlu `tiles.bin` ise 103. ofsette başlar:

```
00000060: 6174 6f6d 7921 0a00 1122 3344 5566 7788  atomy!..."3DUfw.
00000070: 99aa bbcc ddee ff                        .......
```

Hiçbir şey sıkıştırılmaz. Oluşturucunun [hizalama](/tr/glossary/alignment/) seçeneğiyle, `DATA`'dan önceki sıfır [dolgu](/tr/glossary/padding/) başlık boyutunu yukarı yuvarlar ve her dosyanın ardından dolgu gelir.

## Allegro DAT: nesne listesini saran bir packfile

Allegro 4 veri dosyasını packfile katmanı üzerinden okur; bu yüzden ilk 4 byte geri kalanın sıkıştırılıp sıkıştırılmadığını söyler. Bütün sayılar big-endian'dır.

```
00000000: 736c 682e 414c 4c2e 0000 0002 7072 6f70  slh.ALL.....prop
00000010: 4e41 4d45 0000 0004 4e4f 5445 4441 5441  NAME....NOTEDATA
00000020: 0000 0019 0000 0019 4669 6c65 2041 6e61  ........File Ana
```

[`slh.` imzası](/tr/magic/73-6c-68-2e/) olduğu gibi saklandığını belirtir; `slh!` olsaydı geri kalanın tamamı tek bir LZSS akışı olurdu. `ALL.` nesne listesini başlatır ve 8. ofsette nesne sayısı, 2 durur.

## Özellikler nesneden önce gelir

Bir nesne sıfır ya da daha fazla özellik parçasıyla başlar. Her biri `prop` metni, 4 karakterlik bir tür (bir [FourCC](/tr/glossary/fourcc/)), 4 byte'lık boyut ve sıfır byte ile bitmeyen değerden oluşur. Örnekteki ilk özellik 12. ofsette başlar: `NAME`, 4 byte'lık değeri `NOTE`. Nesne 28. ofsette gelir: tür `DATA` (ikili veri), sıkıştırılmış boyut 25, sıkıştırılmamış boyut 25, ardından 40. ofsetten itibaren 25 byte'lık `File Anatomy sample data` ve bir satır sonu.

Boyutların eşit olması nesnenin olduğu gibi saklandığını gösterir. `slh.` olarak kalan bir dosyada tek başına paketlenen nesne, sıkıştırılmamış boyutunu eksi işaretli saklar. Ad nesnede değil özelliktedir: grabber ayrıca `ORIG` (kaynak dosya) ve `DATE` özelliklerini yazar ve ürettiği başlık dosyası her `NAME`'i bir indeks sabitine çevirir.

## Bir bitmap nesnesi

İkinci nesnenin adı `TILE`, türü `BMP ` (sonunda bir boşlukla):

```
00000040: 0a70 726f 704e 414d 4500 0000 0454 494c  .propNAME....TIL
00000050: 4542 4d50 2000 0000 1600 0000 1600 0800  EBMP ...........
00000060: 0400 040b 3055 7a9f c4e9 0e33 587d a2c7  ....0Uz....3X}..
00000070: ec11 36                                  ..6
```

22 byte'ı 93. ofsetteki üç adet 16 bit değerle başlar: renk derinliği 8, genişlik 4 ve yükseklik 4. 99. ofsetten itibaren gelen 16 piksel, ayrı bir `PAL` nesnesindeki palete ait indekslerdir. Dosya 115 byte'ta biter; ne içindekiler tablosu ne kapanış bölümü vardır, okuyucu nesneleri sırayla gezer.

## Gran Turismo VOL: 2048 byte'lık bloklardan bir birim

İlk PlayStation'daki Gran Turismo 2 verilerini GTFS (Gran Turismo File System) yapısındaki tek büyük bir `.vol` biriminde, `GT2.VOL`'da tutar; Gran Turismo 3 ve sonrası başka birim yapıları kullanır. Yapı topluluk belgelerinden ve araçlarından gelir ve little-endian'dır:

```
00000000: 4754 4653 0000 0000 0500 0300 0000 0000  GTFS............
00000010: dc07 0000 a00f 0000 bd17 0000 c01f 0000  ................
00000020: 0020 0000 0000 0000 0000 0000 0000 0000  . ..............
```

[`GTFS` imzasını](/tr/magic/47-54-46-53/) dört sıfır byte izler. 8. ofsette ofset sayısı, 5, 10. ofsette girdi sayısı, 3 durur; 12-15. ofsetler sıfır olan ayrılmış bir sözcüktür. [Ofset tablosu](/tr/glossary/offset-table/) 16. ofsette başlar.

## Alt bitlerinde dolgu taşıyan ofsetler

Her 32 bit ofset iki değer taşır. 11-31. bitler blok adresidir: adresi almak için alt 11 bit temizlenir. Alt 11 bit, verinin ardından bir sonraki [sektör](/tr/glossary/sector/) boyutundaki bloğa kadar gelen dolgudur.

| # | Saklanan | Blok adresi | Alt 11 bit | Görev |
|---|---|---|---|---|
| 0 | `0x07DC` | `0x0000` | 2.012 | başlık |
| 1 | `0x0FA0` | `0x0800` | 1.952 | dizin |
| 2 | `0x17BD` | `0x1000` | 1.981 | `readme.txt` |
| 3 | `0x1FC0` | `0x1800` | 1.984 | `data.bin` |
| 4 | `0x2000` | `0x2000` | 0 | birim sonu |

Boyut, bir sonraki blok adresinden saklanan ofset çıkarılarak bulunur: `readme.txt` için `0x1800 − 0x17BD` = 67 byte. Başlığın kendisi 2.048 − 2.012 = 36 byte'tır: 16 byte ve beş adet 4 byte'lık ofset. Tablonun son girdisi `0x2000`, dosya boyutuna, 8.192'ye eşittir.

## Dizin ve dosya gövdeleri

Tablodaki 1 numaralı ofset `0x800`'deki dizini gösterir. Her girdi 32 byte'tır: 4 byte'lık zaman damgası, 2 byte'lık ofset numarası, bir bayrak byte'ı ve sıfırlarla doldurulmuş 25 byte'lık ad.

```
00000800: 00ca 9a3b 0100 012e 0000 0000 0000 0000  ...;............
00000820: 00ca 9a3b 0200 0072 6561 646d 652e 7478  ...;...readme.tx
00000840: 10d8 9a3b 0300 8064 6174 612e 6269 6e00  ...;...data.bin.
```

0 numaralı girdi `.`, yani köktür: bayrağı `0x01` (dizin), ofset numarası 1'dir: dizinlerde bu numara, listesinin başladığı dizin girdisini gösterir; burada `readme.txt`. `readme.txt`'in ofset numarası 2, bayrağı `0x00`'dır. `data.bin`'in ofset numarası 3, bayrağı `0x80`'dir, yani son girdidir; zaman damgası bir saat sonrası olan 1.000.003.600'dür. Topluluğun GT2 birim araçları bunu [Unix zaman damgası](/tr/glossary/unix-timestamp/) olarak okur; 1.000.000.000, 2001-09-09 01:46:40 UTC'dir.

`readme.txt`'in 67 byte'ı `0x1000`'de `File Anatomy synthetic GT volume sample.` ile başlar; `data.bin` ise `0x1800`'de `00`'dan `3F`'e kadar olan byte'ları taşır. Sıfır dolgu her bloğu 2.048 byte'a tamamlar; bu yüzden 67 byte'lık bir dosya bütün bir blok kaplar.

## Sık sorulan sorular

### Allegro nesnesi adını neden nesnenin dışında tutar?

Adlar, kaynak dosya adları ve tarihler isteğe bağlı üst verilerdir; bu yüzden Allegro onları nesnenin önünde `prop` parçaları olarak saklar. Nesnenin kendisi yalnızca bir tür, iki boyut ve veriden oluşur.

### Bir .dat dosyasının başındaki "slh!" ne anlama gelir?

Sıkıştırılmış dosyanın packfile sihirli sayısıdır: ardından gelen her şey tek bir LZSS akışıdır, bu yüzden `ALL.` ancak açıldıktan sonra görünür. `slh.` ise veri dosyasının olduğu gibi saklandığını belirtir.

### Gran Turismo VOL ofsetleri neden 2048'in katı değildir?

Her ofsetin alt 11 biti o bloğun verisinden sonraki dolguyu taşır. Blok adresini almak için bu bitler temizlenir (AND `0xFFFFF800`). Bir sonraki blok adresinden saklanan ofset çıkarılınca dosya boyutu bulunur.
