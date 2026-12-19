---
title: Fallout, FTL ve Saints Row 2 oyun arşivlerinin içi
description: Fallout 1 DAT baştaki big-endian bir ağaçtır, Fallout 2 DAT 8 byte'lık alt bilgiden okunur, FTL dizininde boş yuvalar var, VPP_PC ise 2048'e hizalanır.
date: 2026-12-11
tags: oyun arşivleri, fallout, ftl, saints row 2, vpp, dat
formats: fallout1dat, fallout2dat, ftldat, vpp
---

Fallout'un iki `.dat` sürümü dizini zıt uçlara koyar, FTL'nin `.dat` dosyası bir ofset dizini tutar, Saints Row 2'nin `.vpp_pc` paketi ise her bloğu 2048 byte'a hizalar. Üç `.dat` biçiminde de [sihirli sayı](/tr/glossary/magic-number/) yoktur; okuyucu yalnızca yapının tutarlı olup olmadığını denetleyebilir.

Bu site için byte byte yazılan örnekler şunlardır: [Fallout 1 DAT](/tr/fallout1dat/) (194 byte), [Fallout 2 DAT](/tr/fallout2dat/) (254), [FTL DAT](/tr/ftldat/) (332) ve [VPP_PC](/tr/vpp/) (10.240).

## Fallout 1: baştaki big-endian dizin ağacı

Fallout (1997) tüm sayıları big-endian saklar (bkz. [byte sırası](/tr/glossary/endianness/)). 16 byte'lık başlık doğrudan dizin adlarına geçer:

```
00000000: 0000 0002 0000 000a 0000 0000 6955 b900  ............iU..
00000010: 012e 0454 4558 5400 0000 0100 0000 0a00  ...TEXT.........
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | Dizin sayısı | 2 |
| 4 | 4 | Bilinmeyen 1 | `0xA` |
| 8 | 4 | Bilinmeyen 2 | 0 |
| 12 | 4 | Zaman damgası | `0x6955B900`, 2026-01-01 00:00:00 UTC |

Her ad bir uzunluk byte'ı ve metinden oluşur: `01 2E` arşivin kökü olan ".", `04 54 45 58 54` ise `TEXT` adıdır. Oyun [Unix zaman damgasını](/tr/glossary/unix-timestamp/) dikkate almaz.

Ardından adların sırasıyla her dizin için bir blok gelir. Her bloğun 16 byte'lık bir başlığı vardır: dosya sayısı, `0xA`, `0x10` ve yine zaman damgası. `0x10` her dosya girdisindeki dört 32 bitlik sayının boyutudur. Kök dizinin bloğu 0x17 ofsetinde başlar ve tek dosya listeler:

```
00000020: 0000 1069 55b9 000a 5245 4144 4d45 2e54  ...iU...README.T
00000030: 5854 0000 0020 0000 0086 0000 001d 0000  XT... ..........
```

`0A` uzunluk byte'ı ve `README.TXT` adından sonra girdi 0x32 ofsetinde başlar:

| Ofset | Alan | Değer |
|---|---|---|
| 0x32 | Öznitelikler | `0x20`, düz |
| 0x36 | Ofset | `0x86` |
| 0x3A | Özgün boyut | 29 byte |
| 0x3E | Paketli boyut | 0 |

Özniteliklerin 4–7. bitleri saklama kipini verir: `0x20` düz byte'lar, `0x40` LZSS blokları, `0x10` ya da sıfır sözcük ise tek bir LZSS akışı demektir. 0x42 ofsetindeki `TEXT` bloğu `HELLO.TXT` (`0xA3` ofsetinde 12 byte) ve `NOTES.TXT` (`0xAF` ofsetinde 19 byte) dosyalarını listeler. Ağaç, üç dosyanın verisinin başladığı 0x86 ofsetinde biter. Okuyucu ağacı 0. byte'tan dolaşır ve dizin adını dosya adıyla birleştirir; böylece ikinci dosya `TEXT\HELLO.TXT` olur.

## Fallout 2: önce veri, en sonda alt bilgi

Fallout 2 (1998) düzeni tersine çevirdi ve little-endian'a geçti. Dosya verisi 0. byte'ta başlar; tek sabit yer dosyanın sonudur. Son 8 byte bir alt bilgidir:

```
000000f0: 0000 8600 0000 6000 0000 fe00 0000       ......`.......
```

0xF6 ofsetinde ağaç boyutu `60 00 00 00`, yani 96 byte okunur. 0xFA ofsetinde arşiv boyutu `FE 00 00 00`, yani 254 byte okunur ve dosya uzunluğuna eşit olmalıdır. Ağaç alt bilginin 96 byte öncesinde başlar: 254 − 8 − 96 = 150, yani 0x96. Arşiv, tıpkı [bir ZIP](/tr/blog/why-zip-is-read-from-the-end/) gibi sondan okunur.

```
00000090: 0a0b 0c0d 0e0f 0300 0000 0f00 0000 5445  ..............TE
000000a0: 5854 5c52 4541 444d 452e 5458 5400 4f00  XT\README.TXT.O.
```

Ağaç düz bir listedir. 0x96 ofsetindeki dosya sayısı 3'tür. Her girdi 32 bitlik ad uzunluğu, ters eğik çizgili tam yol, 1 byte'lık sıkıştırma bayrağı ve üç 32 bitlik değerden oluşur:

| Yol | Bayrak | Açılmış | Paketli | Veri ofseti |
|---|---|---|---|---|
| `TEXT\README.TXT` | 0, saklanmış | 79 | 79 | `0x0` |
| `DATA\NOTES.TXT` | 1, zlib | 270 | 55 | `0x4F` |
| `ART\TINY.BIN` | 0, saklanmış | 16 | 16 | `0x86` |

Sıkıştırılmış dosya eksiksiz bir [zlib](/tr/glossary/zlib/) akışıdır: 0x4F ofsetinde `78 DA` (deflate, 32 KiB pencere, seviye 3), 49 byte [deflate](/tr/glossary/deflate/) verisi ve 0x82 ofsetinde `0x81C060EB` değerli bir [Adler-32](/tr/glossary/adler-32/).

## FTL: boş yuvaları olan bir ofset dizini

FTL: Faster Than Light (2012), 1.5 sürümüne kadar `data.dat` ve `resource.dat` için daha basit, little-endian bir arşiv kullandı: bir yuva sayısı, 32 bitlik ofsetlerden bir dizin ve ardından girdiler.

```
00000000: 0400 0000 1400 0000 af00 0000 0000 0000  ................
00000010: f700 0000 8400 0000 0f00 0000 6461 7461  ............data
```

| Ofset | Alan | Değer |
|---|---|---|
| 0 | Dizin boyutu | 4 yuva |
| 4 | Yuva 0 | `0x14`, `data/sample.xml` |
| 8 | Yuva 1 | `0xAF`, `data/notes.txt` |
| 12 | Yuva 2 | 0, boş |
| 16 | Yuva 3 | `0xF7`, `data/config.xml` |

0 değerli yuva boştur. Boş yuvalar, bir aracın dizinden sonraki veriyi taşımadan dosya eklemesini sağlar. Her girdi bir veri boyutu, bir yol uzunluğu, [NUL sonlandırıcısı](/tr/glossary/null-terminator/) olmayan eğik çizgili yol ve ham byte'lardan oluşur. 0x14 ofsetinde veri boyutu `84 00 00 00`, yani 132 byte; yol uzunluğu `0F 00 00 00`, yani 15 byte'tır. XML 0x2B ofsetinde başlar ve 0x2B + 132 = 0xAF, yani bir sonraki girdidir.

Hiçbir şey sıkıştırılmaz. FTL 1.6.1 bu düzeni `PKG` ile başlayan bir paket biçimiyle değiştirdi.

## Saints Row 2: 2048 byte'a hizalı VPP paketi

PC'deki Saints Row 2, Volition'ın paket dosyası sürüm 4'ü kullanır ve bir sihirli sayısı vardır: [`CE 0A 89 51`](/tr/magic/ce-0a-89-51/), yani little-endian saklanmış `0x51890ACE` değeri; ardından sürüm 4 gelir.

```
00000000: ce0a 8951 0400 0000 7361 6d70 6c65 2e76  ...Q....sample.v
```

`sample.vpp_pc` adı 65 byte'lık bir alanı doldurur, 0x49 ofsetinde boş bir 256 byte'lık yol alanı gelir ve 3 byte'lık [dolgu](/tr/glossary/padding/) sayıları 0x14C ofsetine taşır:

```
00000150: 0000 0000 0200 0000 0028 0000 3800 0000  .........(..8...
00000160: 1000 0000 0900 0000 4d00 0000 ffff ffff  ........M.......
```

| Ofset | Alan | Değer |
|---|---|---|
| 0x14C | Bayraklar | 0, düz saklanmış |
| 0x154 | Dosya sayısı | 2 |
| 0x158 | Paket boyutu | 10.240 byte |
| 0x15C | Dizin boyutu | 56 byte |
| 0x160 | Dosya adları boyutu | 16 byte |
| 0x164 | Uzantılar boyutu | 9 byte |
| 0x168 | Sıkıştırılmamış veri boyutu | 77 byte |
| 0x16C | Sıkıştırılmış veri boyutu | `0xFFFFFFFF`, sıkıştırılmamış |

Başlık 0x17C ofsetinde biter ve 1.668 sıfır byte onu 2048'e tamamlar. Her blok, bir DVD [sektörü](/tr/glossary/sector/) boyu olan 2048 byte'lık bir sınırda başlar (bkz. [hizalama](/tr/glossary/alignment/)); bu yüzden bloklar 0x800, 0x1000, 0x1800 ve 0x2000 ofsetlerindedir. 0x800 ofsetindeki dizin 28 byte'lık girdiler taşır; ikincisi 0x81C ofsetinde başlar:

```
00000810: 1d00 0000 ffff ffff 0000 0000 0700 0000  ................
00000820: 0400 0000 0000 0000 2000 0000 2d00 0000  ........ ...-...
```

Ad ofseti 7, uzantı ofseti 4, veri ofseti `0x20`, boyutu 45 byte'tır; `0xFFFFFFFF` sıkıştırılmış boyutu dosyanın düz saklandığını gösterir. Adlar ve uzantılar, NUL ile biten dizgelerden oluşan iki havuzda durur:

```
00001000: 7265 6164 6d65 0073 6574 7469 6e67 7300  readme.settings.
00001800: 7478 7400 7874 626c 0000 0000 0000 0000  txt.xtbl........
```

İlk havuzda 7. ofsetteki ad `settings`, ikincide 4. ofsetteki uzantı `xtbl`'dir; dosya `settings.xtbl` olur. 0x2000 ofsetindeki veri bloğunda `readme.txt` 29 byte kaplar, ardından 3 byte dolgu gelir ve `settings.xtbl` 0x20 ofsetinde başlar. 77 byte'lık veri boyutu bu dolguyu da sayar. Bayrakların 0. ve 1. bitleri birlikte açıksa veri bloğu tek bir zlib akışıdır ve dizin ofsetleri açılmış byte'ların içini gösterir.

## Sık sorulan sorular

### Sihirli sayısı olmayan bir .dat dosyası nasıl tanınır?

Yapısının tutarlı olup olmadığına bakılarak. Fallout 2 DAT kendi dosya uzunluğuyla biter. Fallout 1 DAT küçük bir dizin sayısı ve okunabilir adlarla başlar. FTL DAT'ta sıfır olmayan her yuva, dizinin ötesinde yolu okunabilen bir girdiyi gösterir.

### Fallout 2 neden dizinini sona koyar?

Paketleyici tüm dosya verisini tek geçişte yazabilir, her ofset ve boyut belli olunca da dizini sona ekler. Okuyucunun dizini bulması için son 8 byte yeterlidir.

### İki dosyalık bir VPP_PC paketi neden 10 KB?

Beş bloğunun, yani başlık, dizin, adlar, uzantılar ve verinin her biri 2048 byte'lık bir sınırda başlar ve sıfırla doldurulur. Bu yüzden 77 byte dosya verisi 10.240 byte yer kaplar.
