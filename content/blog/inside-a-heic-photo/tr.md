---
title: Bir HEIC fotoğrafının içi, byte byte
description: HEIC fotoğrafı bir öğe listesidir: karolar, grid, küçük resim ve Exif. 2.080 byte'lık bir dosyayı ftyp kutusundan GPS konumuna kadar geziyoruz.
date: 2026-12-22
tags: heic, heif, hevc, exif, fotoğraf
formats: heic
---

HEIC dosyası küçük bir dizin ve ardından gelen bir ya da daha çok kodlanmış görselden oluşur. Her görselin ne olduğunu ve nasıl birleştirileceğini dizin söyler. Gördüğünüz fotoğraf bir karo ızgarası (grid) olabilir; yanında küçük resim ve kamera verisi saklanır.

Örnekler, [HEIC sayfasındaki](/tr/heic/) 2.080 byte'lık dosyadan alındı: bu site için çizilmiş 120 × 100 piksellik bir resim. Dosyada üç üst düzey [kutu](/tr/glossary/box/) var:

| Kutu | Ofset | Boyut | İçeriği |
|---|---|---|---|
| `ftyp` | 0x0 | 32 byte | markalar |
| `meta` | 0x20 | 881 byte | dizin |
| `mdat` | 0x391 | 1.167 byte | kodlanmış görseller ve Exif |

Her kutu 4 byte'lık big-endian bir boyut ve 4 byte'lık bir türle başlar.

## ftyp: dosyanın türü

```
00000000: 0000 0020 6674 7970 6865 6963 0000 0000  ... ftypheic....
00000010: 6d69 6631 6d69 6166 4d69 4842 6865 6963  mif1miafMiHBheic
```

İlk dört byte kutunun boyutunu verir: 0x20 = 32. Ardından 4. ofsette [`66 74 79 70`](/tr/magic/66-74-79-70/) türü, 8. ofsette ana marka `heic` gelir. 4 byte'lık alt sürümden sonra uyumlu markalar sıralanır: `mif1`, `miaf`, `MiHB` ve `heic`.

`mif1` bir HEIF görsel dosyasını gösterir ama codec adı vermez. `heic` ise görselin H.265 de denen HEVC ile kodlandığını söyler.

## pitm ve iinf: yedi öğe

HEIF, içeriğin her parçasına öğe (item) der. `meta` kutusundaki `pitm`, birincil öğeyi, yani görüntüleyicinin göstereceği öğeyi bildirir:

```
00000070: 0100 0000 0e70 6974 6d00 0000 0000 0500  .....pitm.......
```

Öğe kimliği 0x7D'deki iki byte'tır: `00 05`. Fotoğraf 5 numaralı öğedir.

0x7F'deki `iinf` kutusu yedi öğenin hepsini listeler. Her öğenin kimliğini ve türünü taşıyan bir `infe` kutusu vardır:

```
000000e0: 0000 0000 1569 6e66 6502 0000 0000 0500  .....infe.......
000000f0: 0067 7269 6400 0000 0015 696e 6665 0200  .grid.....infe..
```

Burada 5 numaralı öğenin türü 0xF1'deki `grid`'dir. Listenin tamamı şöyle:

| Öğe | Tür | Görevi |
|---|---|---|
| 1-4 | `hvc1` | her biri 64 × 64 piksellik karolar |
| 5 | `grid` | karolardan oluşan fotoğraf |
| 6 | `hvc1` | 60 × 50 piksellik küçük resim |
| 7 | `Exif` | kamera verisi |

5 dışındaki bütün öğelerde gizli bayrağı açıktır; bu, `infe` bayraklarının sonundaki 1'dir. Görüntüleyici bunları ayrı resimler olarak göstermez.

## iref: öğeler birbirine nasıl bağlanır

0x120'deki `iref` kutusu öğeleri kimlikleriyle bağlar:

```
00000120: 0000 003c 6972 6566 0000 0000 0000 0014  ...<iref........
00000130: 6469 6d67 0005 0004 0001 0002 0003 0004  dimg............
00000140: 0000 000e 7468 6d62 0006 0001 0005 0000  ....thmb........
00000150: 000e 6364 7363 0007 0001 0005 0000 01a5  ..cdsc..........
```

- `dimg`: 5 numaralı öğe 4 öğeden türetilir: 1, 2, 3 ve 4.
- `thmb`: 6 numaralı öğe, 5 numaralı öğenin küçük resmidir.
- `cdsc`: 7 numaralı öğe, 5 numaralı öğeyi betimler.

## ipco ve ipma: bir kez saklanan özellikler

Genişlik, renk ve çözücü ayarları birer özelliktir. `ipco` kutusu bunlardan sekizini saklar, `ipma` ise hangi öğenin hangisini kullandığını söyler.

| No | Kutu | Ofset | Değer |
|---|---|---|---|
| 1 | `hvcC` | 0x16C | karoların HEVC ayarları |
| 2 | `ispe` | 0x1E5 | 64 × 64 |
| 3 | `colr` | 0x1F9 | renk kodları 1, 13, 6, tam aralık |
| 4 | `pixi` | 0x20C | 8 bitlik 3 kanal |
| 5 | `ispe` | 0x21C | 120 × 100 |
| 6 | `irot` | 0x230 | döndürme, burada 0° |
| 7 | `hvcC` | 0x239 | küçük resmin HEVC ayarları |
| 8 | `ispe` | 0x2B3 | 60 × 50 |

Dört karo 1-4 numaralı özellikleri paylaşır; böylece dosya HEVC ayarlarını hepsi için bir kez saklar. Bu ayarlar, çözücünün resim verisinden önce ihtiyaç duyduğu VPS, SPS ve PPS adlı üç parametre kümesini taşır.

5 numaralı öğenin `ipma` içindeki kaydı 0x2F3'tedir: `00 05 04 05 03 04 86`. Yani 5 numaralı öğenin 4 özelliği var: 5, 3, 4 ve 6. Son byte `06` değil `86`'dır, çünkü üst biti özelliğin zorunlu (essential) olduğunu gösterir. `irot`'u tanımayan bir okuyucu öğeyi göstermemelidir.

## Grid: dört karodan bir fotoğraf

Grid öğesi yalnızca 8 byte'tır ve `meta` içindeki küçük `idat` kutusunda durur:

```
00000300: 0400 0000 1069 6461 7400 0001 0100 7800  .....idat.....x.
00000310: 6400 0000 8069 6c6f 6301 0000 0044 0000  d....iloc....D..
```

Tanım 0x309'da sürüm 0 ve bayraklar 0 ile başlar. Ardından `01 01`, satır ve sütun sayılarını birer eksik olarak verir; yani grid 2 × 2'dir. `00 78` ve `00 64` çıktı boyutudur: 120 × 100.

Dört adet 64 × 64 karo 128 × 128 piksel kaplar. Okuyucu karoları satır satır yerleştirir, sağdan 8, alttan 28 piksel keser.

Karolar sayesinde bir program fotoğrafın parçalarını aynı anda ya da yalnızca ekranda görünen bölümünü çözebilir. Apple, [HEIF üzerine 2017 konuşmasında](https://developer.apple.com/videos/play/wwdc2017/513/) kendi karo boyutunu 512 × 512 piksel olarak verdi.

## iloc: byte'ların yeri

0x311'deki `iloc` kutusu her öğenin yerini verir:

| Öğe | Ofset | Uzunluk |
|---|---|---|
| 1 | 0x399 | 114 |
| 2 | 0x40B | 255 |
| 3 | 0x50A | 51 |
| 4 | 0x53D | 106 |
| 5 | `idat` içinde 0x0 | 8 |
| 6 | 0x5A7 | 261 |
| 7 | 0x6AC | 372 |

5 numaralı öğe yapım yöntemi 1'i kullanır; ofseti `idat` verisinin başından sayılır. Diğerleri yöntem 0'ı kullanır; onların ofsetleri dosyanın başından sayılır.

## mdat: kodlanmış karolar

Medya verisi kutusu 0x391'de başlar, 1 numaralı öğe de kutunun 8 byte'lık başlığının hemen ardından gelir:

```
00000390: 7400 0004 8f6d 6461 7400 0000 6e28 01af  t....mdat...n(..
000003a0: 58e7 2dcc bbe9 b99d 4d56 2f39 e560 6125  X.-.....MV/9.`a%
```

0x399'daki `00 00 00 6E`, ardından 110 byte geldiğini söyler. Bunlar tek bir NAL birimidir; HEVC verisi bu paketlerden oluşur. Birimin başlığı `28 01`'dir. Tür, ilk byte'ın 6-1. bitlerindedir ve 20 eder. Bu, başka bir resme ihtiyaç duymayan bir IDR resmidir. 0x39F'den başlayan kalan 108 byte sıkıştırılmış veridir.

## Exif öğesi ve konum

7 numaralı öğe 0x6AC'de başlar:

```
000006a0: b394 b88c 9f76 83c2 1d58 60d0 0000 0006  .....v...X`.....
000006b0: 4578 6966 0000 4d4d 002a 0000 0008 0006  Exif..MM.*......
```

İlk dört byte, `00 00 00 06`, TIFF başlığından önce kaç byte atlanacağını söyler. Atlanan altı byte, [JPEG](/tr/jpeg/)'deki gibi `Exif` ve iki sıfırdır. TIFF başlığı `4D 4D 00 2A` 0x6B6'dadır ve bütün [Exif](/tr/glossary/exif/) ofsetleri oradan sayılır. Bundan sonrası, her [TIFF dosyasındaki](/tr/blog/inside-tiff-exif-and-icc-profiles/) gibi bir [IFD](/tr/glossary/ifd/) ağacıdır.

Örnekteki değerler uydurmadır: üretici `Example Phones`, model `Sample Phone 1`, çekim zamanı 2026:01:02 03:04:05. 0x7BA'daki GPS dizini 12° 34′ 56″ K, 65° 43′ 21″ D konumunu verir. Gerçek bir telefon fotoğrafı sizin konumunuzu aynı yerde taşıyabilir. Paylaşmadan önce nelere bakılacağını [meta veri yazısı](/tr/blog/file-metadata-and-privacy/) anlatıyor.

## Sık sorulan sorular

### HEIC ile HEIF aynı şey mi?

Tam olarak değil. HEIF kapsayıcı formattır ve her codec'e izin verir. HEIC, görselleri HEVC ile kodlanmış bir HEIF dosyasıdır; `ftyp` kutusunda `heic` ya da `heix` gibi bir marka bulunur.

### HEIC'in AVIF'ten farkı nedir?

Kutular aynı ailedendir, codec farklıdır. HEIC öğelerinin türü `hvc1`'dir ve ayarları `hvcC`'dedir. [AVIF](/tr/avif/) öğelerinin türü `av01`'dir ve ayarları `av1C`'dedir.

### HEIC dosyasının adını değiştirerek JPEG yapabilir miyim?

Hayır. Ad değişir ama byte'lar yine bir boyut ve `ftyp` ile başlar; JPEG ise `FF D8 FF` ile başlar. Bir dönüştürücünün HEVC karolarını çözmesi, birleştirmesi ve sonucu JPEG olarak yeniden kodlaması gerekir.

### HEIC dosyasında her zaman karo bulunur mu?

Hayır. Birincil öğe tek bir `hvc1` görseli olabilir. [HEIC sayfasındaki](/tr/heic/) 661 byte'lık hazır örnek 64 × 48 piksellik tek bir görsel taşır; `iref` kutusu ve grid'i yoktur.
