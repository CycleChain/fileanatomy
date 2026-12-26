---
title: TIFF, Exif ve ICC profillerinin içi, byte byte
description: Exif bir TIFF dizin ağacıdır; ICC profili ise 128 byte'lık başlık ve etiket tablosudur. 496 byte'lık bir TIFF'i ve 584 byte'lık bir profili elle okuyoruz.
date: 2026-12-11
updated: 2026-12-26
tags: tiff, exif, icc, renk yönetimi, üst veri
formats: tiff, icc
---

Bir fotoğraf piksellerinin yanında iki şey daha taşır: üst veri (ne zaman, nasıl ve nerede çekildiği) ve renk profili (sayılarının hangi renklere karşılık geldiği). Üst veri, JPEG'in içinde bile neredeyse her zaman bir TIFF dizinidir. Renk profili bir ICC profilidir ve JPEG'de, PNG'de (orada zlib ile sıkıştırılır), TIFF'te ya da tek başına bir `.icc` dosyasında aynı düzeni taşır. [PSD dosyası](/tr/blog/inside-a-psd-file/) ikisini de numaralı kaynaklarında tutar: Exif 1058, ICC profili 1039 numaradadır.

Örnekler bu site için hazırlanmış iki dosyadan alındı: Exif ve GPS dizinleri olan 496 byte'lık bir [TIFF](/tr/tiff/) ve sRGB benzeri bir ekran için 584 byte'lık bir [ICC profili](/tr/icc/).

## 8 byte'lık TIFF başlığı

```
00000000: 4949 2a00 0800 0000 0f00 0001 0400 0100  II*.............
```

İlk iki byte byte sırasını belirler: `II` (Intel) little-endian, `MM` (Motorola) big-endian demektir (bkz. [endianness](/tr/glossary/endianness/)). Ardından bu sırayla 42 gelir: `2A 00`. Bu yüzden little-endian bir TIFF'in [imzası](/tr/magic/49-49-2a-00/) `49 49 2A 00`'dır, big-endian olanı ise [`4D 4D`](/tr/magic/4d-4d/) `00 2A` ile başlar. Son dört byte ilk dizinin ofsetidir: başlığın hemen ardındaki `0x8`.

## IFD: bir sayı, girdiler ve bir bağlantı

Bir [IFD](/tr/glossary/ifd/) (görüntü dosyası dizini) üç parçadan oluşur: 2 byte'lık girdi sayısı, etikete göre sıralı 12 byte'lık girdiler ve sonraki IFD'nin 4 byte'lık ofseti. Burada 8. ofsetteki sayı `0F 00`, yani 15 girdi; girdiler 10. ofsetten 189. ofsete kadar uzanır. 190. ofsetteki sonraki IFD ofseti 0'dır: dosyada tek sayfa vardır.

Her girdi 2 byte'lık etiket, 2 byte'lık tür (1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL…), 4 byte'lık sayı ve 4 byte'lık değer ya da ofsetten oluşur. 10. ofsetteki ilk girdi `00 01 04 00 01 00 00 00 08 00 00 00`: etiket `0x0100` ImageWidth, tür 4 (LONG), sayı 1, değer 8. Dört byte'a sığan değer girdinin içinde durur; sığmayan değerde son alan bir ofsettir. 34. ofsetteki BitsPerSample girdisinin türü 3 (SHORT), sayısı 3'tür; bu altı byte eder, bu yüzden girdi `0xC2` ofsetini gösterir:

```
00000020: 0000 0201 0300 0300 0000 c200 0000 0301  ................
...
000000c0: 0000 0800 0800 0800 4669 6c65 2041 6e61  ........File Ana
```

`0xC2` ofsetinde değeri 8 olan üç SHORT vardır: kırmızı, yeşil ve mavi için 8'er bit. IFD0'ın diğer etiketleri 8 × 4 piksellik sıkıştırılmamış bir RGB görüntüsü tanımlar (Compression 1, PhotometricInterpretation 2). Ayrıca `File Anatomy TIFF sample` açıklamasını, Software'i, `2026:01:01 00:00:00` DateTime değerini, StripOffsets'i ve StripByteCounts'u taşır. 25 byte'lık açıklama gibi uzunluğu tek sayı olan bir değerin ardına bir [dolgu](/tr/glossary/padding/) byte'ı eklenir, çünkü sonraki değer çift bir ofsette başlamalıdır.

## Exif bir TIFF IFD'sidir

IFD0'ın son iki etiketi başka IFD'leri gösterir. `0x8769` etiketi Exif IFD'sinin ofsetini, `0x104` değerini taşır:

```
00000100: 3a30 3000 0500 9a82 0500 0100 0000 4601  :00...........F.
```

İlk dört byte DateTime metnini bitirir. Ardından gelen `05 00`, IFD0'dakiyle aynı düzende 5 girdi olduğunu söyler. İlki `0x829A` ExposureTime etiketidir: tür 5 (RATIONAL), sayı 1, değer `0x146` ofsetinde. RATIONAL, pay ve paydadan oluşan iki LONG'dur:

```
00000140: 0000 0000 0000 0100 0000 7d00 0000 0e00  ..........}.....
```

`0x146` ofsetindeki `01 00 00 00 7D 00 00 00`, 1/125 eder: 0,008 saniyelik pozlama. Sonraki çift, 14/5, FNumber değeridir: f/2.8. Diğer Exif girdileri ISOSpeedRatings 100, DateTimeOriginal `2026:01:01 00:00:00` ve ColorSpace 1 (sRGB) değerleridir.

[Exif](/tr/glossary/exif/) bundan ibarettir. Bir [JPEG](/tr/jpeg/) dosyasında APP1 segmenti `Exif` ve iki sıfır byte'ı, ardından bu yapıyı taşır: TIFF başlığı, IFD0, Exif IFD'si. Ofsetler bu TIFF başlığından sayılır; yani Exif'li bir JPEG, içinde küçük bir TIFF dosyası taşır. [HEIC](/tr/heic/) fotoğrafı aynı yapıyı [`Exif` türünde bir öğe](/tr/blog/inside-a-heic-photo/) olarak taşır.

## GPS IFD'si

`0x8825` etiketi `0x16A` ofsetini gösterir. Burada kendi etiket numaraları olan üçüncü bir IFD durur. Girdi sayısı `02 00`'dır ve girdiler ardından gelir:

```
00000170: 0400 0000 0203 0000 1200 0200 0700 0000  ................
00000180: 8801 0000 0000 0000 5747 532d 3834 0000  ........WGS-84..
```

GPSVersionID dört BYTE'ı, `2, 3, 0, 0` değerlerini, girdinin içinde tutar. GPSMapDatum, `0x188` ofsetindeki 7 ASCII byte'ı gösterir: `WGS-84`. Örnekte koordinat yoktur; bir telefon buraya GPSLatitude ve GPSLongitude etiketlerini de yazar, her biri üç RATIONAL'dır (bkz. [üst veri ve gizlilik](/tr/blog/file-metadata-and-privacy/)).

Pikseller en sonda gelir: StripOffsets 400 (`0x190`), StripByteCounts 96, yani 8 × 4 × 3 byte. TIFF her sıralamaya izin verir, çünkü okuyucu yalnızca ofsetleri izler.

## ICC profili: 128 byte'lık başlık

Bir ICC profili, onu taşıyan dosya ne olursa olsun big-endian'dır ve başlığı her zaman 128 byte'tır:

```
00000000: 0000 0248 0000 0000 0440 0000 6d6e 7472  ...H.....@..mntr
00000010: 5247 4220 5859 5a20 07ea 0001 0001 0000  RGB XYZ ........
00000020: 0000 0000 6163 7370 0000 0000 0000 0000  ....acsp........
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | Profil boyutu | 584 (`0x248`) |
| 8 | 4 | Sürüm | `04 40` = 4.4.0 |
| 12 | 4 | Aygıt sınıfı | `mntr`, ekran |
| 16 | 4 | Renk uzayı | `RGB ` |
| 20 | 4 | Profil bağlantı uzayı | `XYZ ` |
| 24 | 12 | Oluşturma tarihi | 2026-01-01 00:00:00 |
| 36 | 4 | Profil imzası | `acsp` |
| 64 | 4 | Görüntü oluşturma amacı | 0, algısal |
| 68 | 12 | PCS aydınlatıcısı | X 0,9642, Y 1,0000, Z 0,8249 |
| 84 | 16 | Profil kimliği | `0880E609…837FB58C` |

Sihirli sayı 0. ofsette değildir: 36. ofsetteki [`acsp`](/tr/magic/61-63-73-70/) değeridir. Aygıt sınıfı ve renk uzayı [FourCC](/tr/glossary/fourcc/) kodlarıdır. Sürüm byte'ı `0x40` iki sayı taşır: üst yarısında alt sürüm 4, alt yarısında hata düzeltme sürümü 0. Aydınlatıcı, s15Fixed16 sayılarla yazılmış D50'dir: `00 00 F6 D6`, 63.190 / 65.536 = 0,9642 eder. Profil kimliği, bayraklar, görüntü oluşturma amacı ve kimlik alanları sıfırlanmış tüm profilin MD5 özetidir. Ayrıştırıcı onu yeniden hesaplar: geçerli.

## Etiket tablosu

128. ofsetteki 4 byte'lık sayı, 10, etiket tablosunu başlatır. Her girdi 12 byte'tır: bir imza, profilin başından sayılan bir ofset ve bir boyut.

```
00000080: 0000 000a 6465 7363 0000 00fc 0000 004c  ....desc.......L
...
000000e0: 0000 0020 6754 5243 0000 0228 0000 0020  ... gTRC...(... 
```

| Etiket | Anlamı | Ofset | Boyut |
|---|---|---|---|
| `desc` | Profil açıklaması | `0xFC` | 76 |
| `cprt` | Telif hakkı | `0x148` | 100 |
| `wtpt` | Ortam beyaz noktası | `0x1AC` | 20 |
| `chad` | Kromatik uyarlama | `0x1C0` | 44 |
| `rXYZ`, `gXYZ`, `bXYZ` | Kırmızı, yeşil, mavi ana renkler | `0x1EC`, `0x200`, `0x214` | 20'şer |
| `rTRC`, `gTRC`, `bTRC` | Ton eğrileri | `0x228` | 32 |

Üç ton eğrisi aynı 32 byte'ı paylaşır. Tablo 132. ofsetten 251. ofsete kadar uzanır; etiket verisi 252. ofsetten (`0xFC`) son byte'a kadar sürer: toplam 584 byte.

## Etiket verisinin içi

Her etiketin verisi 4 byte'lık bir tür imzası ve 4 ayrılmış byte ile başlar. `desc` bir `mluc` (çok dilli Unicode) kaydıdır; tek `enUS` metni UTF-16BE'dir: `File Anatomy sRGB sample`. Ana renkler `XYZ ` değerleridir; kırmızı için X 0,4361, Y 0,2225, Z 0,0139'dur. `0x228` ofsetindeki eğri bir `para`, yani parametrik eğridir:

```
00000230: 0003 0000 0002 6666 0000 f2a7 0000 0d59  ......ff.......Y
00000240: 0000 13d0 0000 0a5b                      .......[
```

Fonksiyon türü 3'te önce doğrusal bir parça, ardından bir üs eğrisi gelir: g 2,4, a 0,9479, b 0,0521, c 0,0774, d 0,0405. Bunlar sRGB aktarım fonksiyonunun sayılarıdır. Renk motoru her kanalı eğriyle doğrusallaştırır, sonra ana renk matrisiyle D50 altındaki XYZ uzayına ulaşır. İkinci bir profil rengi oradan ekrana ya da yazıcıya taşır.

## Sık sorulan sorular

### Exif, TIFF'ten ayrı bir dosya formatı mı?

Hayır. Exif verisi, Exif standardının eklediği etiketlerle birlikte bir TIFF başlığı ve IFD'lerden oluşur. JPEG'de APP1 segmentinde, `Exif` ve iki sıfır byte'ın ardında, HEIC fotoğrafında ise `Exif` türünde bir öğede durur. TIFF dosyasında Exif IFD'si, `0x8769` etiketiyle IFD0'a bağlanır.

### rTRC, gTRC ve bTRC neden aynı ofseti gösteriyor?

Etiket tablosu her imzayı bir ofset ve boyuta eşler; iki etiketin aynı veriyi paylaşmasını engelleyen bir kural yoktur. Tüm kanallar aynı eğriyi kullanıyorsa tek kopya yeter.

### Bir ICC profilinin sihirli sayısı nerede?

36. ofsette: dört byte'lık `acsp`. 0. ofsette profil boyutu durur ve bu değer dosyadan dosyaya değişir.
