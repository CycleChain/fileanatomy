---
title: .xz dosyasının içinde: akışlar, bloklar ve dizin
description: 200 byte'lık bir .xz dosyasını elle okuyoruz: akış bayrakları, blok başlığı, bir LZMA2 parçası, CRC-64, dizin ve onu geriden gösteren kapanış.
date: 2026-12-22
updated: 2026-12-24
tags: xz, lzma2, sıkıştırma, tar.xz, crc-64
formats: xz, lzma, tar
---

Kaynak arşivleri ve Linux paketleri çoğu zaman `.tar.xz` ile biter. Verinin çevresindeki [XZ formatı](/tr/xz/) küçüktür: bir başlık, bloklar, bir dizin ve bir kapanış. Sıkıştırılmış verinin kendisi dışında bütün sayıları elle okunabilir.

Örnek bu site için yapıldı. 200 byte uzunluğundadır ve 148 byte'lık bir metin tutar. Başı şöyle:

```
00000000: fd37 7a58 5a00 0004 e6d6 b446 04c0 8701  .7zXZ......F....
00000010: 9401 2101 1600 0000 0000 0000 1132 b924  ..!..........2.$
00000020: e000 9300 7f5d 0023 1a49 8667 418a d2f0  .....].#.I.gA...
```

Sonu da şöyle:

```
000000a0: bbb8 753f 8000 0000 9fd7 80a0 ac76 6230  ..u?.........vb0
000000b0: 0001 a301 9401 0000 e982 5d52 b1c4 67fb  ..........]R..g.
000000c0: 0200 0000 0004 595a                      ......YZ
```

## Akış başlığı: 12 byte

[`FD 37 7A 58 5A 00`](/tr/magic/fd-37-7a-58/) imzadır: FD byte'ı, `7zXZ` metni ve bir sıfır byte'ı. Belirtim iki ucun da nedenini verir: eski .lzma biçimindeki hiçbir dosya FD ile başlamaz, metinde de sıfır byte'ı geçmez. Bu yüzden dosya türünü tahmin eden bir program dosyayı ikisinden biri sanmaz.

`00 04` akış bayraklarıdır. İlk byte ayrılmıştır. İkincisi her bloktan sonra gelen sağlamayı adlandırır:

| Değer | Sağlama | Boyut |
|---|---|---|
| 00 | yok | 0 |
| 01 | CRC-32 | 4 byte |
| 04 | CRC-64 | 8 byte |
| 0A | SHA-256 | 32 byte |

`E6 D6 B4 46` bu iki byte'ın [CRC-32](/tr/glossary/crc-32/) değeridir ve [little-endian](/tr/glossary/endianness/) saklanır. Okuyucu, başlığın sağlam gelip gelmediğini 12 byte sonra bilir.

## Blok başlığı

Blok başlığı 0x0C'de kendi boyutuyla başlar: `04`, (4 + 1) × 4 = 20 byte demektir. Bayrak byte'ı `C0`'ın üstteki iki biti 1'dir. Bunlar paketli ve açılmış boyutun geleceğini, alttaki iki bit de tek bir filtre olduğunu söyler.

İki boyut da değişken uzunluklu sayılardır. Her byte düşük olanlardan başlayarak 7 bit taşır, en üst biti de bir byte daha geleceğini söyler. Bu, [LEB128](/tr/glossary/leb128/) ile aynı düzendir:

- `87 01`: 7 + 1 × 128 = 135 byte, paketli boyut.
- `94 01`: 20 + 1 × 128 = 148 byte, açılmış boyut.

Ardından filtre gelir: `21` LZMA2'dir, `01` bir byte'lık özelliği olduğunu söyler, `16` ise sözlük boyutudur: 8 MiB. Okuyucu, yazdığı veriyi geriye dönük tutmak için bu kadar bellek ister. Yedi sıfır byte'ı başlığı doldurur, başlık CRC-32'siyle biter.

Bu iki boyut isteğe bağlıdır. `xz` onları birden çok iş parçacığıyla paketlerken yazar, çünkü biten blok, başlığı yazılmadan önce bellekte hazırdır. Tek iş parçacığıyla ise önce başlığı yazar ve boyutları atlar. [XZ sayfasındaki](/tr/xz/) “Tek iş parçacığı, CRC-32” örneği böyle bir dosyadır.

## LZMA2 parçaları

Veri 0x20'de başlar. LZMA2 onu parçalara böler; her parçanın ilk byte'ı türünü söyler:

- `00` parçaları bitirir.
- `01` ve `02` sıkıştırılmamış veridir: küçülmeyen, en çok 64 KiB.
- `80` ve üstü LZMA verisidir: açıldığında en çok 2 MiB.

Burada `E0` vardır: sözlüğü sıfırlayan ve yeni özellikler getiren LZMA verisi. Sonraki sayılar bir eksik saklanır ve yüksek byte önce gelir. `00 93`, 147 + 1 = 148 byte açılmış boyuttur; `00 7F`, 127 + 1 = 128 byte paketli boyuttur. `5D` üç LZMA ayarını, lc 3, lp 0 ve pb 2'yi tek byte'a sığdırır.

Ondan sonraki 128 byte bir aralık kodlayıcısının çıktısıdır. Kendi alanları yoktur: her bit kendinden öncekilere bağlıdır. LZMA'nın bunu nasıl yaptığını [sıkıştırma yazısı](/tr/blog/compression-inside-files/) anlatır.

0xA6'daki `00` parçaları bitirir. Başlık 135 byte demişti; 6 + 128 + 1 de 135 eder. Bir sıfır byte'ı daha bloğu dördün katına tamamlar.

## Sağlama açılmış veriyi kapsar

0xA8'deki sekiz byte, 148 byte'lık metnin CRC-64 değeridir. Başlıklardaki CRC-32 değerleri hiçbir şey açmadan karşılaştırılabilir. Bunun içinse metin gerekir; bu yüzden okuyucu bozuk veriyi ancak bloğun sonunda fark eder.

“Bozuk veri” örneğinde 0x40'taki tek bir bit değişiktir. Bütün CRC-32 değerleri hâlâ tutar, yalnızca CRC-64 tutmaz.

## Dizin ve kapanış

Blok başlığı boyutlarını atlayabilir, dizin atlamaz. 0xB0'da, bir sonraki bloğun başlık boyutunun duracağı yerde `00` ile başlar. `01` blok sayısıdır ve her bloğun iki sayısı vardır:

- `A3 01`: 35 + 128 = 163. 20 byte başlık, 135 byte veri, 8 byte sağlama. Dolgu byte'ı sayılmaz.
- `94 01`: 148, yine açılmış boyut.

İki dolgu byte'ı ve bir CRC-32 dizini bitirir.

Son 12 byte kapanıştır. Bir CRC-32 ile başlar. `02 00 00 00` geri boyuttur: (2 + 1) × 4 = 12 byte, yani dizinin uzunluğu. Akış bayrakları yinelenir ve `59 5A`, yani “YZ”, dosyayı kapatır.

Formatın sondan okunabilmesini sağlayan budur. Okuyucu kapanışı alır, 12 byte geriye, dizine gider ve hiçbir şey açmadan her bloğun nerede başladığını öğrenir. `xz -l` boyutları böyle listeler. Birden çok blok varsa okuyucu yalnızca aradığı byte'ları tutan bloğu da açabilir, çünkü her blok boş bir sözlükle başlar.

`cat` ile uç uca eklenen iki .xz dosyası yine geçerli bir .xz dosyasıdır: iki akıştır ve içerikleri sırayla çıkar. Aralarında dördün katı kadar sıfır byte'ı durabilir.

## Bir .tar.xz dosyasının içine bakmak

.xz dosyası tek bir dosya tutar ve adını saklamaz. Klasörler ve adlar içindeki [tar arşivinden](/tr/tar/) gelir. [XZ sayfasında](/tr/xz/) İçerik sekmesi en çok 64 MB'ı tarayıcınızda açar ve tar'daki dosyaları listeler; her birinin Aç düğmesi vardır. Bir [Debian paketinin](/tr/blog/inside-a-deb-package/) içindeki `data.tar.xz` de aynı biçimde açılır.

## Daha eski .lzma dosyası

.xz'den önce .lzma vardı: 13 byte başlık ve veri, başka hiçbir şey yok. [LZMA sayfasındaki](/tr/lzma/) örneğin başı şöyle; 141 byte'lık dosya 138 byte'lık bir metin tutar:

```
00000000: 5d00 0080 00ff ffff ffff ffff ff00 231a  ].............#.
00000010: 4986 6741 8ad2 f076 ff83 b787 779e 547e  I.gA...v....w.T~
```

- `5D`, yukarıdaki LZMA2 parçasındaki ayar byte'ının aynısıdır: lc 3, lp 0, pb 2.
- `00 00 80 00` sözlük boyutudur: 8 MiB.
- Sekiz FF byte'ı, başlık yazılırken açılmış boyutun bilinmediğini anlatır. Veriyi o zaman bir bitiş işareti kapatır. Boyutu bilen bir program onu buraya yazıp işareti atlayabilir.
- 0x0D'deki `00`, aralık kodlayıcısının her zaman sıfır olan ilk byte'ıdır. Ondan sonraki her şey veridir.

İmza yoktur. Okuyucu yalnızca sayıların anlamlı olup olmadığına bakabilir: `xz`, 2^n ya da 2^n + 2^(n-1) byte'lık bir sözlük ve 256 GiB'tan küçük bir boyut ister.

Sağlama da yoktur. Örnekte 0x0D'den başlayarak her seferinde tek bir biti değiştirmek 1.024 farklı dosya verir. `xz` bunların 1.020'sinde hata bildirir, çünkü veri kısa sürede anlamını yitirir. Kalan dördü sessizce açılır: metin “File” yerine “Dile”, “Bile”, “Nile” ya da “Gile” ile başlar. .xz dosyasındaki sağlama bu durum içindir.

`.tar.lzma` ya da `.tlz`, bu biçimde paketlenmiş bir tar'dır. İçindeki dosyalar da İçerik sekmesinde listelenir.

## Sık sorulan sorular

### Bir .xz dosyasında kaç blok olduğunu nasıl görürüm?

`xz -l dosya.xz` akış ve blok sayısını yazar; `xz -lvv dosya.xz` her bloğu konumu, boyutları, sağlaması ve filtreleriyle listeler. İkisi de veriyi açmaz.

### xz neden “Unexpected end of input” der?

Dosya kapanışından önce bitiyordur. Çoğu zaman yarım kalmış bir indirmedir. Eksiksiz bloklar yine de açılabilir; `xz -dc dosya.xz` hatayı bildirmeden önce onları yazar.

### .xz ile .7z aynı şey mi?

Hayır. İkisi de LZMA2 kullanabilir, ama .7z adları, klasörleri ve zamanları tutan bir arşivdir. .xz ise genellikle bir tar'ı saran tek bir sıkıştırılmış akıştır.

### Hangi sağlamayı seçmeliyim?

Bir şey söylenmezse `xz` CRC-64 kullanır; bu, kazara oluşan hasarı bulur. Linux çekirdeğindeki küçük çözücü CRC-32 okur, bu yüzden onun için hazırlanan dosyalar `--check=crc32` ile paketlenir. Hiçbir sağlama dosyayı bilerek değiştiren birine karşı korumaz, çünkü o kişi sağlamayı yeniden hesaplayabilir.
