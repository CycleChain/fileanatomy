---
title: Doom WAD, Quake PAK ve diğer erken dönem oyun arşivleri
description: 1990'lardan dört oyun arşivi dosyalarını nasıl bulur: sondaki WAD dizini, Quake PACK dizini, Dune II ad listesi ve Heroes II özet tablosu.
date: 2026-12-11
tags: wad, pak, agg, doom, quake, dune ii, heroes of might and magic, oyun arşivleri
formats: wad, quakepak, dune2pak, agg
---

1990'larda bir oyun, verisini birkaç büyük arşiv halinde dağıtırdı ve her arşiv tek bir soruyu yanıtlar: adı verilen bir dosyanın byte'ları nerede? Doom'un WAD'ı ve Quake'in PAK'ı, 12 byte'lık bir başlıktan verinin ardından gelen dizine işaret eder. Dune II'nin PAK'ında başlık yoktur; dosya, ofset ve ad listesiyle başlar. Heroes of Might and Magic II'nin AGG'si her dosyanın özetini başta, adları ise en sonda tutar.

Aşağıdaki örneklerin hepsi bu site için byte byte yazıldı ve dört biçimden hiçbiri bir şey sıkıştırmaz.

## Doom WAD: sona işaret eden başlık

Bir [Doom WAD](/tr/wad/) dosyası dört ASCII harfle, lump sayısıyla ve dizin ofsetiyle başlar; ikisi de 32 bit [little-endian](/tr/glossary/endianness/) sayıdır:

```
00000000: 5057 4144 0600 0000 fa00 0000 4000 4000  PWAD........@.@.
```

Örnekte 6 lump vardır ve dizin `0xFA`'da (250) başlar. [`PWAD` imzası](/tr/magic/50-57-41-44/) bir yama WAD'ını, yani kullanıcı yapımı bir harita gibi bir eklentiyi işaretler. Oyunun kendi veri dosyasında `IWAD` yazar; motor önce onu yükler ve PWAD'daki bir lump, IWAD'daki aynı adlı lump'ın yerine geçer.

Lump denen veri blokları 12. ofsette başlar, kendi başlıkları yoktur ve dizin son lump'tan sonra gelir. Her dizin girdisi 16 byte'tır: 4 byte ofset, 4 byte boyut ve sıfır byte'larıyla doldurulmuş 8 byte'lık ad:

```
000000f0: 3031 0000 a000 0000 0000 0c00 0000 0000  01..............
00000100: 0000 4d41 5030 3100 0000 0c00 0000 1400  ..MAP01.........
00000110: 0000 5448 494e 4753 0000 2000 0000 3800  ..THINGS.. ...8.
00000120: 0000 4c49 4e45 4445 4653 5800 0000 7800  ..LINEDEFSX...x.
```

Altı girdi 250. ofsetten 346 byte'lık dosyanın son byte'ı olan 345. ofsete kadar uzanır:

| Lump | Ofset | Boyut |
|---|---|---|
| `MAP01` | `0xC` | 0 |
| `THINGS` | `0xC` | 20 |
| `LINEDEFS` | `0x20` | 56 |
| `SIDEDEFS` | `0x58` | 120 |
| `VERTEXES` | `0xD0` | 16 |
| `SECTORS` | `0xE0` | 26 |

`MAP01`'in boyutu 0'dır. Bu bir işaretçidir: verisi olmayan bir ad; ondan sonraki lump'lar o haritaya aittir. `LINEDEFS` adı 8 byte'ın hepsini doldurur; bu yüzden okuyucu [null sonlandırıcıda](/tr/glossary/null-terminator/) değil, 8 byte'ta durmalıdır.

Her lump sabit boyutlu kayıtlardan oluşan bir dizidir. `THINGS` 10 byte'lık iki nesne tutar: (64, 64) konumunda 1. oyuncu başlangıcı ve (192, 192) konumunda, `0xC` bayraklarıyla (zorluk 4-5 ve pusu) 2014 türünde bir sağlık bonusu. 4 byte'lık dört köşe 256'ya 256'lık bir kare çizer ve 14 byte'lık dört linedef bunları birleştirir; 26 byte'lık sektörün zemini 0'da, tavanı 128'dedir. Oynanabilir bir harita ayrıca bir node builder'ın hesapladığı `SEGS`, `SSECTORS`, `NODES`, `REJECT` ve `BLOCKMAP` lump'larını ister.

## Quake PAK: aynı plan, yollarla

Quake (1996) aynı planı korudu ve adları uzattı. Bir [Quake PAK](/tr/quakepak/) başlığı da 12 byte'tır:

```
00000000: 5041 434b 8500 0000 c000 0000 5361 6d70  PACK........Samp
```

[`PACK`](/tr/magic/50-41-43-4b/) sihirli sayısından sonra dizin ofseti `0x85` (133) ve dizin uzunluğu 192 byte gelir. Dosya sayısı yazılmaz: 192 / 64 = 3 girdi. Her girdi 56 byte'lık bir yol, ardından 4 byte ofset ve 4 byte boyuttur:

```
00000080: 5041 4b22 0a70 726f 6773 2f72 6561 646d  PAK".progs/readm
00000090: 652e 7478 7400 0000 0000 0000 0000 0000  e.txt...........
```

0 numaralı girdi 133. ofsette `progs/readme.txt` ile başlar ve sıfırlarla 56 byte'a tamamlanır; 189. ofsetteki ofset alanı `0x0C`, 193. ofsetteki boyut 47'dir. 1 ve 2 numaralı girdiler `maps/test.ent` ile `scripts/hello.cfg`'dir. Üç dosya 12'den 132'ye kadar art arda dizilir, dizin de 133'ten 324'e kadar uzanır. Oyun dosyaları bu yollarla ister; bu yüzden bir modun PAK'ı aynı yolu saklayarak ana oyunun bir dosyasının yerine geçebilir.

## Dune II PAK: liste dosyanın başıdır

Westwood'un Dune II'si (1992) daha basit bir [PAK](/tr/dune2pak/) kullanır: sihirli sayı, sayaç ya da başlık yoktur. Dosya bir girdi tablosuyla başlar; her girdi 4 byte'lık bir ofset ve sıfırla biten DOS 8.3 biçiminde bir addır:

```
00000000: 3000 0000 5445 5354 2e56 4f43 0061 0000  0...TEST.VOC.a..
00000010: 0052 4541 444d 452e 5458 5400 8800 0000  .README.TXT.....
00000020: 5041 4c45 5454 452e 5041 4c00 0000 0000  PALETTE.PAL.....
```

| Ofset | Alan | Örnekteki değer |
|---|---|---|
| 0 | 1. dosyanın ofseti | `0x30` (48) |
| 4 | 1. dosyanın adı | `TEST.VOC` |
| 13 | 2. dosyanın ofseti | `0x61` (97) |
| 17 | 2. dosyanın adı | `README.TXT` |
| 28 | 3. dosyanın ofseti | `0x88` (136) |
| 32 | 3. dosyanın adı | `PALETTE.PAL` |
| 44 | Tablo sonu | 0 |

Adların uzunlukları farklı olduğundan girdilerinki de farklıdır: 13, 15 ve 16 byte. 0 ofseti tabloyu bitirir; bazı yazıcılar oraya arşiv boyutunu yazar. Boyut alanı yoktur: bir dosya sonraki ofsete, sonuncusu ise arşivin sonuna kadar sürer. `TEST.VOC` 97 − 48 = 49 byte, `README.TXT` 39 byte, `PALETTE.PAL` 184 − 136 = 48 byte'tır.

Sihirli sayı olmadığından ayrıştırıcı biçimi düzeninden tanır: ilk ofset olan 48 aynı zamanda tablonun uzunluğudur, ofsetler artar ve her ad geçerli bir 8.3 adıdır. Dosyalar kendi biçimlerini korur. `TEST.VOC` `Creative Voice File` ile başlar; `PALETTE.PAL` ise VGA paletlerinde olduğu gibi her değeri en çok 63 olan, üçer byte'lık 16 renk tutar.

## Heroes II AGG: önce özetler, en son adlar

Heroes of Might and Magic II verisini bir [AGG](/tr/agg/) arşivinde tutar: 2 byte'lık dosya sayısı, ardından her dosya için ad özeti, ofset ve boyut taşıyan 12 byte'lık bir girdi.

```
00000000: 0300 58b9 6692 2600 0000 1900 0000 3d56  ..X.f.&.......=V
00000010: 1f4a 3f00 0000 1000 0000 12a4 2b4a 4f00  .J?.........+JO.
00000020: 0000 0c00 0000 4669 6c65 2041 6e61 746f  ......File Anato
```

| Girdi | Ad özeti | Ofset | Boyut |
|---|---|---|---|
| 1 | `0x9266B958` | `0x26` | 25 |
| 2 | `0x4A1F563D` | `0x3F` | 16 |
| 3 | `0x4A2BA412` | `0x4F` | 12 |

Tablo 2 + 3 × 12 = 38'de, yani ilk dosyanın başladığı `0x26`'da biter. Dosyalar 38'den 90'a kadar uzanır. Adlar en sonda, tablo sırasıyla 15'er byte olarak gelir:

```
00000050: 1428 3c50 6478 8ca0 b4c8 dc52 4541 444d  .(<Pdx.....READM
00000060: 452e 5458 5400 0000 0000 4752 4944 2e42  E.TXT.....GRID.B
00000070: 494e 0000 0000 0000 0052 414d 502e 4249  IN.......RAMP.BI
00000080: 4e00 0000 0000 0000                      N.......
```

Ad bloğu 136 − 3 × 15 = 91. ofsette (`0x5B`) başlar. Her 15 byte'lık yuva, sıfırla biten 13 byte'lık bir ad ve okuyucuların atladığı 2 byte'tan oluşur; örnekte bu iki byte 0'dır.

Özet, dosyanın tablodaki kimliğidir; fheroes2 motoru her addan özeti yeniden hesaplar ve biri tutmazsa arşivi reddeder. İşlev adı son karakterinden ilkine doğru okur ve her karakteri büyük harfe çevirir. Her adımda 32 bitlik özeti 5 bit sola döndürür, sonra karakterlerin birikimli toplamını ve karakterin kendisini ekler. `README.TXT` tablodaki ilk değer olan `0x9266B958`'i verir; `readme.txt` de aynı özeti verir.

## Bir dosyayı bulmanın dört yolu

WAD ve Quake PAK, bir ZIP dosyasının [merkezi dizini](/tr/glossary/central-directory/) gibi çalışır: dizin en son yazılır, böylece dosya eklenip dizin yeniden yazılabilir (bkz. [ZIP neden sondan okunur](/tr/blog/why-zip-is-read-from-the-end/)). Dune II ve AGG [ofset tablosunu](/tr/glossary/offset-table/) başa koyar ve sihirli sayı taşımaz; bu yüzden okuyucu dosyayı kabul etmeden önce bütün düzenin tutarlı olduğunu denetler.

## Sık sorulan sorular

### WAD dosyası dizinini neden sonda tutar?

Başlık dizin ofsetini taşıdığı için dizin herhangi bir yerde olabilir. Dizini en son yazmak, bir aracın var olan veriyi taşımadan lump eklemesine izin verir.

### IWAD ile PWAD arasındaki fark nedir?

Düzen aynıdır; yalnızca 4 byte'lık sihirli sayı farklıdır. `IWAD` oyunun eksiksiz veri dosyasını işaretler. `PWAD` ise lump'ları aynı adlı lump'ların yerine geçen bir eklentiyi işaretler.

### Dune II PAK ile Quake PAK nasıl ayırt edilir?

Quake PAK `PACK` ile başlar. Dune II PAK ise tablosunun uzunluğuna eşit 32 bitlik bir ofsetle, ardından `TEST.VOC` gibi bir 8.3 adıyla başlar.

### AGG arşivi neden ad özetleri saklar?

Özet dosyanın kimliğidir: 32 bitlik bir sayıyı karşılaştırmak bir adı karşılaştırmaktan hızlıdır ve fheroes2 motoru arşive güvenmeden önce her özeti adıyla denetler. Sonda saklanan adlar, araçların dosyaları listelemesini sağlar.
