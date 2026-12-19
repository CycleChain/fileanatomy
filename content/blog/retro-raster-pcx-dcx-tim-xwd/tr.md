---
title: PCX, DCX, TIM ve XWD: dört eski raster biçim
description: DOS, faks yazılımları, PlayStation ve X11'den dört bitmap biçimi. Her biri genişliği, derinliği, paleti ve pikselleri nasıl saklar, küçük örneklerle.
date: 2026-12-11
tags: pcx, dcx, tim, xwd, raster görüntü, palet, run-length kodlama, playstation, x11
formats: pcx, dcx, tim, xwd
---

PNG öncesinin dört bitmap biçimi oyun dosyalarında, faks arşivlerinde ve eski Unix ekran görüntülerinde hâlâ karşımıza çıkar: DOS'taki PC Paintbrush'ın PCX'i, PCX sayfalarını üst üste koyan DCX, PlayStation'ın TIM'i ve X11'in XWD'si. Dördü de genişliği, derinliği, renkleri ve piksellerin yerini kendi yoluyla anlatır.

Örnekler 993 byte'lık bir [PCX](/tr/pcx/), 4.386 byte'lık bir [DCX](/tr/dcx/), 128 byte'lık bir [TIM](/tr/tim/) ve 193 byte'lık bir [XWD](/tr/xwd/); aşağıdaki değerler bu sitenin ayrıştırıcılarından gelir.

## PCX: bir byte'lık işaret ve 128 byte'lık başlık

PCX dosyası `0A` ile başlar. Bu, ZSoft işaretidir. Tek byte zayıf bir kanıttır; bu yüzden okuyucu başlığın geri kalanını da denetlemelidir. PCX'in [sihirli sayı](/tr/glossary/magic-number/) sözlüğünde girdisi olmamasının nedeni budur.

```
00000000: 0a05 0108 0000 0000 0f00 0700 6400 6400  ............d.d.
00000040: 0001 1000 0100 1000 0800 0000 0000 0000  ................
```

Bütün sayılar little-endian'dır (bkz. [byte sırası](/tr/glossary/endianness/)).

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 1 | Üretici | `0x0A` (ZSoft) |
| 1 | 1 | Sürüm | 5 (PC Paintbrush 3.0 ve sonrası) |
| 2 | 1 | Kodlama | 1 (RLE) |
| 3 | 1 | Piksel başına bit | 8 |
| 4 | 8 | Xmin, Ymin, Xmax, Ymax | 0, 0, 15, 7 |
| 16 | 48 | EGA paleti | 16 × RGB, 8 bitte kullanılmaz |
| 65 | 1 | Renk düzlemleri | 1 |
| 66 | 2 | Satır başına byte | 16 |

Boyut bir pencere olarak verilir: genişlik Xmax − Xmin + 1 = 16, yükseklik Ymax − Ymin + 1 = 8. Derinlik, piksel başına bit ile düzlem sayısının çarpımıdır; burada 8 × 1. 24 bitlik PCX 8 bit ve 3 düzlem kullanır. 74. ofsetten başlayan 54 byte'lık dolgu başlığı 128 byte'a tamamlar.

## PCX'te run-length kodlama

Pikseller 128. ofsette başlar. Üst iki biti açık bir byte (`C0` ve üstü) alt 6 bitinde bir sayı taşır; sonraki byte o kadar kez tekrarlanır. Diğer her byte tek bir pikseldir.

```
00000080: c400 c401 c402 c403 c400 c401 c402 c403  ................
000000a0: 0405 0001 0203 0405 0001 0203 0405 0001  ................
```

1. tarama satırı `C4 00 C4 01 C4 02 C4 03`'tür: dörder piksellik dört tekrar, 16 byte'lık satır için 8 byte. 5. ile 8. satırlar her pikselde değiştiği için her biri 16 düz byte'tır. `C0` ya da üstü bir piksel değeri sayı olarak okunacağından, kodlayıcı onu tek piksellik bir tekrar olarak, `C1 xx` biçiminde yazar.

## PCX: palet dosyanın sonunda

Başlıktaki palet 16 renk alır. Sürüm 5, son 769 byte'a 256 renkli bir palet ekledi: `0C` byte'ı ve ardından 768 byte RGB.

```
000000e0: 0c00 0000 ff00 0000 a000 0000 ffff ffff  ................
```

İşaretçi 224. ofsettedir (993 − 769). Renkler sırayla siyah, kırmızı `FF 00 00`, yeşil `00 A0 00`, mavi `00 00 FF`, beyaz ve `FF C8 00`'dır. Yani ilk pikselin rengi dosyanın sonundadır.

## DCX: PCX dosyalarının önünde bir sayfa tablosu

Faks yazılımları birden çok sayfayı tek dosyada tutmak için DCX'i kullanırdı: bir ofset tablosu, ardından eksiksiz PCX görüntüleri.

```
00000000: b168 de3a 0410 0000 9010 0000 0000 0000  .h.:............
```

[İmza](/tr/magic/b1-68-de-3a/), little-endian saklanan `0x3ADE68B1`'dir. Ardından sıfırla biten 32 bitlik sayfa ofsetleri gelir: 1. sayfa `0x1004`'te (4.100), 2. sayfa `0x1090`'da (4.240), bitiş işareti 12. ofsette. Tabloda 1.024 yuva vardır ve bu dosyayı yazan program hepsini ayırmıştır: 4 byte'lık 1.021 boş yuva 16. ile 4.099. ofsetler arasını doldurur. Bu [ofset tablosu](/tr/glossary/offset-table/) iki görüntünün toplamından büyüktür.

```
00001000: 0000 0000 0a05 0108 0000 0000 0300 0100  ................
00001080: 0000 0000 c4ff c400 c400 c4ff c400 c400  ................
```

4.100. ofsette bir PCX başlığı `0A 05 01 08` ile başlar. 1. sayfa 4 × 2 pikseldir ve 4'er byte'lık 3 düzlem taşır, yani 24 bit renk. Bir satırda önce kırmızı, sonra yeşil, sonra mavi düzlem gelir: `C4 FF`, `C4 00`, `C4 00` kırmızı bir satırdır. 4.240. ofsetteki 2. sayfa 3 × 3 pikseldir. Her sayfanın kendi başlığı, boyutu ve derinliği vardır.

## TIM: video belleğinde yeri belli pikseller

PlayStation TIM'i, konsolun 1.024 × 512'lik kare arabelleğine hazır bir dokudur:

```
00000000: 1000 0000 0800 0000 2c00 0000 0000 e001  ........,.......
00000030: bd0b ff03 4c00 0000 8002 0000 0400 0800  ....L...........
00000040: 1032 5476 98ba dcfe 2143 6587 a9cb ed0f  .2Tv....!Ce.....
```

[Kimlik](/tr/magic/10-00-00-00/) `0x10`'dur, ardından `0x8` değerli bayraklar gelir: bit 0-2'de piksel modu 0 (4 bit paletli), bit 3'te CLUT biti. Sonra iki blok gelir; her birinin 12 byte'lık başlığı uzunluğu, VRAM X ve Y'yi, genişliği ve yüksekliği taşır. Görüntü bloğu 76 byte'tır.

| Ofset | Alan | Örnekteki değer |
|---|---|---|
| 8 | CLUT blok uzunluğu | 44 byte |
| 12 | CLUT VRAM X, Y | 0, 480 |
| 16 | CLUT başına renk, CLUT sayısı | 16, 1 |
| 56 | Görüntü VRAM X, Y | 640, 0 |
| 60 | Görüntü genişliği | 16 bitlik 4 birim (16 px) |
| 62 | Görüntü yüksekliği | 8 px |

Genişlik 16 bitlik VRAM birimiyle sayılır: bir birim 4 bitte 4, 8 bitte 2 piksel, 24 bitte bir pikselin üçte ikisini taşır. Renkler de 16 bittir: kırmızı bit 0-4'te, yeşil 5-9'da, mavi 10-14'te, bir de yarı saydamlık biti. 1. girdi `0x0000`'dır ve saydam çizilir; 16. girdi `0x03FF`'tir, tam kırmızı ile tam yeşil, yani sarı. Soldaki piksel alt yarım byte'tadır; bu yüzden ilk satırın `10 32 54 76` byte'ları 0, 1, 2, 3, 4, 5, 6, 7 diye okunur.

## XWD: ekranı da anlatan bir pencere dökümü

`xwd` bir X11 penceresini döker. Big-endian 25 adet 32 bitlik değerden oluşan başlığı, görüntü kadar ekranı da anlatır.

```
00000000: 0000 0071 0000 0007 0000 0002 0000 0008  ...q............
00000010: 0000 0008 0000 0004 0000 0000 0000 0001  ................
00000030: 0000 0008 0000 0003 0000 0000 0000 0000  ................
00000060: 0000 0000 4669 6c65 2041 6e61 746f 6d79  ....File Anatomy
```

Sihirli sayı yoktur: önce başlık boyutu 113, sonra dosya sürümü 7 gelir; bir [imzaya](/tr/magic/00-00-00-07/) en yakın şey bu sürümdür. Ardından pixmap biçimi 2 (ZPixmap, satır başına tam pikseller), derinlik 8, genişlik 8, yükseklik 4. Piksel başına bit (44. ofset) ve satır başına byte (48. ofset) ikisi de 8'dir; bu zaten 32 bitlik bitmap dolgusunun katıdır. Görsel sınıfı 3 (PseudoColor), piksel değerlerini bir paletten geçirir; bu yüzden renk maskeleri 0'dır.

Başlık boyutu 100 değil 113'tür, çünkü pencere adını da sayar: `File Anatomy` ve bir [sıfır sonlandırıcı](/tr/glossary/null-terminator/), 13 byte. Bu yüzden piksel verisinin sabit bir ofseti yoktur.

Ardından 12 byte'lık dört palet girdisi gelir: 32 bitlik piksel değeri, 16 bitlik yoğunluklar olarak kırmızı, yeşil ve mavi, bir bayrak byte'ı (`0x7`, üç kanalın üçü de) ve bir byte [dolgu](/tr/glossary/padding/). 0 piksel değerinin rengi `FFFF 0000 0000`, yani kırmızıdır. 8'er byte'lık dört tarama satırı 161. ofsetten 193 byte'lık dosyanın sonuna kadar sürer.

## Başlıklar neyi ele veriyor

PCX ve DCX, bir DOS boyama programı için resmi anlatır: bir pencere, düzlemler, sonda bir palet. TIM tek bir konsol için bir dokuyu, video belleğindeki yerine kadar anlatır. XWD alındığı ekranı anlatır: byte sırası, bitmap birimi, görsel sınıfı, pencere konumu. Bir dosyayı kendi biçim sayfasına bırakın; her alan kendi satırını alır, dosya tarayıcıda okunur ve hiçbir yere yüklenmez. Diğer biçimler [görüntü biçimleri](/tr/images/) kategorisinde.

## Sık sorulan sorular

### PCX'in neden sihirli sayısı yok?

Her PCX dosyası ZSoft işaretiyle, 0. ofsetteki `0A` ile başlar, ama tek byte zayıf bir kanıttır. Okuyucu başlığı da denetler: bilinen sürüm, 0 ya da 1 olan kodlama değeri, olağan derinlik ve düzlem sayısı, genişliğe yeten bir satır başına byte değeri.

### PCX dosyasında 256 renkli palet nerede?

Sürüm 5, 8 bit ve tek düzlemli bir dosyanın son 769 byte'ında: `0C` byte'ı, ardından 256 RGB üçlüsü.

### Örnekteki TIM genişliği neden 16 değil de 4?

Genişlik 16 bitlik VRAM birimiyle yazılır ve 4 bitlik bir piksel bir birimin dörtte biridir; 16 piksel 4 birim tutar. 8 bitte bu değer 8 olurdu.

### XWD hangi byte sırasını kullanır?

Başlık ve palet big-endian'dır. 28. ofsetteki byte sırası alanı yalnızca piksel verisine uygulanır; örnekte 1'dir (MSBFirst).
