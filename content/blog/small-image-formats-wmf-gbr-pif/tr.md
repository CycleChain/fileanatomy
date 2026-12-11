---
title: WMF, GIMP fırçası ve PIF: üç küçük görsel dosyası
description: WMF bir GDI çizim kayıtları listesi, GIMP fırçası big-endian başlıklı gri bir maske, PIF ise RLE pikselli gömülü sistem bit eşlemidir.
date: 2026-12-11
tags: wmf, gbr, pif, windows metafile, gimp, gömülü sistemler, rle, görseller
formats: wmf, gbr, pif
---

Üç küçük görsel dosyası, üç dar iş. Windows Metafile (`.wmf`) piksel değil, çizim komutları saklar. GIMP fırçası (`.gbr`) bir boyama aracı için tek bir damga saklar. PIF ise mikrodenetleyici ekranı için bir bit eşlem saklar. [WMF örneği](/tr/wmf/) 216 byte, [GIMP fırçası örneği](/tr/gbr/) 191 byte, [PIF örneği](/tr/pif/) 57 byte'tır.

## WMF: öndeki yerleştirilebilir başlık

Çoğu `.wmf` dosyası, Aldus'un resme bir boyut vermek için eklediği 22 byte'lık bir başlıkla başlar; MS-WMF bunu kayıt akışının dışında, META_PLACEABLE adıyla tanımlar. Anahtarı `0x9AC6CDD7`'dir ve little-endian olarak [`D7 CD C6 9A` imzası](/tr/magic/d7-cd-c6-9a/) biçiminde saklanır:

```
00000000: d7cd c69a 0000 0000 0000 e803 e803 a005  ................
00000010: 0000 0000 b152 0100 0900 0003 6100 0000  .....R......a...
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | Anahtar | `0x9AC6CDD7` |
| 6 | 8 | Sınır kutusu | (0, 0) – (1000, 1000) |
| 14 | 2 | İnç başına birim | 1440 (twip) |
| 20 | 2 | Sağlama | `0x52B1`, geçerli |

İnç başına 1.440 birimle 1.000 birimlik kutu yaklaşık 0,69 inç (17,6 mm) genişliğinde basılır. 4. ofsetteki tanıtıcı ve 16. ofsetteki ayrılmış alan sıfırdır. [Sağlama](/tr/glossary/checksum/), kendinden önceki on adet 16 bitlik sözcüğün XOR'udur; iki `0x03E8` sözcüğü birbirini götürür ve geriye `0xCDD7 ^ 0x9AC6 ^ 0x05A0` = `0x52B1` kalır.

## META_HEADER: boyutlar 16 bitlik sözcük cinsinden

Asıl metafile 22. ofsette, 18 byte'lık META_HEADER ile başlar. Tüm sayılar [little-endian](/tr/glossary/endianness/)'dır ve tüm boyutlar byte değil, 16 bitlik sözcük sayar.

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 22 | 2 | Tür | 1 (bellek metafile'ı) |
| 26 | 2 | Sürüm | `0x0300` (Windows 3.0) |
| 28 | 4 | Dosya boyutu | 97 sözcük (194 byte) |
| 32 | 2 | Nesne sayısı | 2 |
| 34 | 4 | En büyük kayıt | 12 sözcük |

24. ofsetteki başlık boyutu her zaman 9 sözcüktür. Dosya boyutu yerleştirilebilir başlığı saymaz: 22 + 97 × 2 = 216. Nesne sayısı, oynatıcıya nesne tablosunda kaç yuva gerektiğini söyler: bir kalem ve bir fırça.

## Kayıtlar: boyut, işlev, parametreler

Başlıktan sonra kayıtlar gelir. Her kayıt, sözcük cinsinden 4 byte'lık bir boyut, 2 byte'lık bir işlev numarası ve parametrelerden oluşur. İşlevin alt byte'ı GDI çağrısını numaralar, üst byte'ı kabaca parametre sözcüklerinin sayısıdır; `0x041B` META_RECTANGLE dört parametre alır.

```
00000070: 0100 0700 0000 1b04 3c00 5a00 0a00 0a00  ........<.Z.....
```

114. ofsetteki kaydın boyutu 7 sözcüktür (14 byte). MS-WMF çoğu parametreyi sondan başa saklar: alt 60, sağ 90, üst 10, sol 10 dikdörtgeni (10, 10) – (90, 60) yapar.

Örnekte 16 kayıt var. META_SETMAPMODE 8 (MM_ANISOTROPIC) ve 100 × 100'lük pencere, çizimi sınır kutusuna yayar. Düz bir kalem (`#C02020`, kalınlık 2) ve düz bir fırça (`#2060C0`) oluşturulma sırasıyla 0 ve 1 numaralı nesne yuvalarını alır. Renk, 4 byte'lık bir ColorRef'tir: kırmızı, yeşil, mavi, sıfır. Kalem stili, çizgi stilini, uç ve birleşim biçimini tutan bir [bayrak](/tr/glossary/flags/) sözcüğüdür. Ardından bir dikdörtgen, bir elips, bir çizgi, metin, iki META_DELETEOBJECT kaydı ve META_EOF gelir.

META_TEXTOUT kendi metnini taşır:

```
000000b0: 0c00 4669 6c65 2041 6e61 746f 6d79 0400  ..File Anatomy..
```

Önce 12 değerini taşıyan uzunluk alanı, sonra çift uzunluğa [dolgulanan](/tr/glossary/padding/) karakterler, ardından Y = 4 ve X = 12 gelir. 210. ofsetteki META_EOF 3 sözcüktür: boyut ve `0x0000` işlevi.

## GIMP fırçası: big-endian ve bir ad

GIMP fırçası, big-endian 32 bitlik sayılarla sabit bir başlık ve ham piksellerden oluşur:

```
00000000: 0000 002f 0000 0002 0000 000c 0000 000c  .../............
00000010: 0000 0001 4749 4d50 0000 0019 4669 6c65  ....GIMP....File
00000020: 2041 6e61 746f 6d79 2072 6f75 6e64 0000   Anatomy round..
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | Başlık boyutu | 47 byte |
| 4 | 4 | Sürüm | 2 |
| 8 | 4 | Genişlik | 12 px |
| 12 | 4 | Yükseklik | 12 px |
| 16 | 4 | Piksel başına byte | 1 (gri tonlamalı) |
| 20 | 4 | Sihirli sayı | `GIMP` |
| 24 | 4 | Aralık | %25 |
| 28 | 19 | Fırça adı | `File Anatomy round` |

[Sihirli sayı](/tr/glossary/magic-number/) 0. ofsette değildir: [`GIMP` imzası](/tr/magic/47-49-4d-50/) beş tamsayıdan sonra, 20. ofsette durur. Sürüm 1 fırçalarında ne sihirli sayı ne de aralık vardır. Başlık boyutu adı da kapsar: 28 sabit byte, 18 karakter ve 46. ofsetteki [sıfır sonlandırıcı](/tr/glossary/null-terminator/) toplam 47 eder. Aralık, bir darbe boyunca damgalar arasındaki boşluktur ve fırça boyutunun yüzdesidir.

## Pikseller bir maskedir

Piksel verisi 47. ofsette başlar: 12 × 12 = 144 byte; 47 + 144 = 191 dosyayı tam olarak bitirir:

```
00000030: 0000 0019 2929 1900 0000 0000 0019 486b  ....))........Hk
```

Her byte, fırçanın orada ne kadar boyadığını söyler: 0 hiç, 255 tam. İlk satır `00 00 00 00 19 29 29 19 00 00 00 00` okunur, yani dairenin soluk üst kenarı; ortadaki satırlar `FF`'ye ulaşır. GIMP gri tonlamalı fırçayı ön plan rengiyle boyar. Piksel başına 4 byte'lık fırça ise RGBA saklar.

## PIF: küçük ekranlar için bir bit eşlem

PIF (Portable Image Format) mikrodenetleyiciler için yapılmıştır. Başlığı sabit ve little-endian'dır; RGB888, RGB565 ya da RGB332 renk ile basit bir run-length kodlaması sunar:

```
00000000: 5049 4600 3900 0000 2800 0000 5249 0800  PIF.9...(...RI..
00000010: 0800 0400 1100 0000 0c00 de7d 0000 00ff  ...........}....
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | İmza | `PIF\0` |
| 4 | 4 | Dosya boyutu | 57 byte |
| 8 | 4 | Piksel verisi ofseti | `0x28` (40) |
| 12 | 2 | Görüntü türü | `0x4952`, RGB888 renk tablolu indeksli |
| 14 | 2 | Piksel başına bit | 8 |
| 16 | 2 | Genişlik | 8 px |
| 18 | 2 | Yükseklik | 4 px |
| 20 | 4 | Görüntü boyutu | 17 byte |
| 24 | 2 | Renk tablosu boyutu | 12 byte (4 renk) |
| 26 | 2 | Sıkıştırma | `0x7DDE` (RLE) |

[`PIF\0` imzası](/tr/magic/50-49-46-00/) 12 byte'lık dosya başlığını açar; ardından 16 byte'lık bilgi başlığı gelir. Görüntü türü `52 49` olarak saklanır, ASCII sütununda "RI" okunur. 28. ofsetteki (`0x1C`) renk tablosu 3 byte'lık dört girdi tutar; pikseller 28 + 12 = 40'ta, piksel verisi ofsetinin gösterdiği yerde başlar.

## RLE paketleri

40. ofsetten başlayan 17 byte, her biri işaretli bir sayaç byte'ıyla başlayan paketlerdir:

```
00000020: 0000 00ff 0000 00ff 0801 f800 0102 0300  ................
00000030: 0102 0308 0204 0304 00                   .........
```

| Ofset | Byte'lar | Anlamı |
|---|---|---|
| 40 | `08 01` | 1 numaralı renk, 8 kez |
| 42 | `F8` + 8 byte | 8 ham piksel: 0 1 2 3 0 1 2 3 |
| 51 | `08 02` | 2 numaralı renk, 8 kez |
| 53 | `04 03` | 3 numaralı renk, 4 kez |
| 55 | `04 00` | 0 numaralı renk, 4 kez |

Pozitif sayaç sonraki pikseli tekrarlar; `F8` −8 demektir, yani sekiz ham piksel gelir; sıfır geçersizdir. Paketler tam 8 × 4 = 32 piksel boyar ve sonuncusu dosyayı 57. byte'ta bitirir.

## Sık sorulan sorular

### WMF dosyası neden D7 CD C6 9A ile başlar?

Bu byte'lar, little-endian sırayla Aldus yerleştirilebilir başlığının `0x9AC6CDD7` anahtarıdır. 22 byte'lık başlık bir sınır kutusu ve inç başına birim ekler. Bu başlığı olmayan bir metafile doğrudan META_HEADER ile, `01 00 09 00` ya da `02 00 09 00` ile başlar.

### GIMP fırçasında sihirli sayı nerededir?

0. ofsette değil, 20. ofsettedir. Sürüm 2 fırçasında önce beş big-endian tamsayı, ardından `GIMP` gelir. Sürüm 1 fırçalarında sihirli sayı yoktur.

### PIF görseli Windows'un .pif kısayoluyla aynı şey mi?

Hayır, yalnızca uzantıları aynıdır. Görsel formatı `50 49 46 00` byte'larıyla, yani "PIF" ve bir sıfır byte'ıyla başlar. Windows'un program bilgi dosyasının düzeni farklıdır.
