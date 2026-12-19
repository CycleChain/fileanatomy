---
title: DICOM ve NITF, byte byte: başlıkların ardındaki görüntü
description: DICOM pikselleri 128 byte'lık önsöz, DICM ve etiketli veri öğeleriyle sarar; NITF sabit genişlikli ASCII başlık ve bölüm uzunlukları tablosu kullanır.
date: 2026-12-11
tags: dicom, nitf, tıbbi görüntüleme, uydu görüntüsü, etiket-uzunluk-değer, sabit genişlikli alanlar
formats: dicom, nitf
---

Bir BT kesiti [DICOM](/tr/dicom/) olarak, bir uydu görüntüsü çoğu zaman [NITF](/tr/nitf/) olarak taşınır. İki format da piksellerin önüne alan alan uzun bir tanım koyar, ama bunu ters yollardan kurar. DICOM etiketli öğelerden oluşan bir listedir; her öğe kendi adını, türünü ve uzunluğunu söyler. NITF ise sabit genişlikli ASCII kutulardan oluşan bir formdur; bir alanın adı, dosyadaki yeridir.

İki örnek aynı biçimde bir görüntü taşır: 8 × 8 boyutunda, piksel başına 8 bit gri bir geçiş, yani 64 byte piksel. DICOM dosyası 764, NITF dosyası 907 byte'tır. İkisi de bu proje için üretildi ve gerçek veri içermez.

## DICOM: 128 byte boşluk, ardından DICM

DICOM Part 10 dosyası 128 byte'lık bir önsözle (preamble) başlar. İçeriğine uygulama karar verir; kullanılmıyorsa tamamı sıfırdır:

```
00000070: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000080: 4449 434d 0200 0000 554c 0400 c400 0000  DICM....UL......
```

[Sihirli sayı](/tr/glossary/magic-number/) 0. ofsette değil, 128. ofsettedir: dört ASCII byte, [`DICM`](/tr/magic/44-49-43-4d/). Önsöz, bir dosyanın aynı anda iki şey olabilmesi içindir; bir uygulama oraya bir [TIFF](/tr/tiff/) başlığı koyabilir.

## Veri öğeleri: etiket, VR, uzunluk, değer

`DICM` imzasından sonra veri öğeleri sıralanır; bu bir [etiket-uzunluk-değer](/tr/glossary/tlv/) tasarımıdır. Örnek dosyanın kodlamasında her öğenin dört parçası vardır:

| Parça | Boyut | Örnekteki ilk öğe |
|---|---|---|
| Etiket | 4 | `02 00 00 00`: grup `0002`, öğe `0000` |
| VR | 2 | `UL`, işaretsiz 32 bit |
| Uzunluk | 2 | 4 |
| Değer | 4 | `C4 00 00 00` = 196 |

Etiket, little-endian iki 16 bit sayıdır ([byte sırası](/tr/glossary/endianness/)) ve `(0002,0000)` diye yazılır. Bu öğe dosya meta bilgisi grup uzunluğudur (File Meta Information Group Length): ardından `0002` grubunun 196 byte'ı gelir, 144. ofsetten 340. ofsete kadar.

VR (value representation, değer gösterimi) iki ASCII harfle yazılan türdür. `OB` (other byte), `OW`, `SQ` ve `UN` gibi birkaç VR, büyük değer taşıyabilmek için 2 ayrılmış byte ve 4 byte'lık bir uzunluk ekler:

```
00000090: 0200 0100 4f42 0000 0200 0000 0001 0200  ....OB..........
000000a0: 0200 5549 1a00 312e 322e 3834 302e 3130  ..UI..1.2.840.10
000000b0: 3030 382e 352e 312e 342e 312e 312e 3700  008.5.1.4.1.1.7.
```

`(0002,0001)` dosya meta bilgisi sürümü `OB` türündedir: ayrılmış `00 00`, uzunluk 2, değer `00 01`. Ardından `(0002,0002)` ortam depolama SOP sınıfı UID'si gelir; VR `UI`, uzunluk 26 (`0x1A`), değer `1.2.840.10008.5.1.4.1.1.7`, yani Secondary Capture Image Storage. Sondaki `00` bir [dolgudur](/tr/glossary/padding/): her değerin uzunluğu çifttir; UID'ler sıfır byte'la, metinler boşlukla doldurulur.

## Meta grubu, dosyanın geri kalanının nasıl okunacağını söyler

`0002` grubu her zaman açık VR'li little endian yazılır. İçindeki `(0002,0010)` aktarım sözdizimi UID'si, dosyanın geri kalanının kodlamasını söyler. Burada değer `1.2.840.10008.1.2.1`, Explicit VR Little Endian'dır; yani hiçbir şey değişmez. Implicit VR Little Endian (`1.2.840.10008.1.2`) her öğeden VR'yi atar; okuyucu türü öğrenmek için her etiketi veri sözlüğünde arar. JPEG ve JPEG 2000 aktarım sözdizimleri yalnızca piksel verisini sıkıştırır.

Meta grubu `(0002,0013)` uygulama sürüm adıyla, `FILE_ANATOMY` ile biter. `2.25.` ile başlayan UID'ler, tek bir ondalık sayı olarak yazılmış bir [UUID](/tr/glossary/uuid/)'dir.

## Hasta, görüntü, pikseller

`0008` grubu örneği (instance) tanımlar: görüntü türü `DERIVED\SECONDARY` (ters eğik çizgi değerleri ayırır), modalite `OT` (other, diğer), dönüştürme türü `WSD` (workstation, iş istasyonu). `0010` grubu hastadır:

```
000001d0: 4353 0400 5753 4420 1000 1000 504e 0a00  CS..WSD ....PN..
000001e0: 414e 4f4e 594d 4f55 5320 1000 2000 4c4f  ANONYMOUS .. .LO
```

`(0010,0010)` hasta adının VR'si `PN`, uzunluğu 10'dur: `ANONYMOUS` ve bir dolgu boşluğu. Gerçek dosyalarda bu grup paylaşılmadan önce silinmeli ya da değiştirilmelidir. Öğeler artan etiket sırasıyla gelir; bu yüzden `0020` grubundaki çalışma ve seri UID'lerinden sonra görüntüyü tanımlayan `0028` grubu yer alır. 598. ofsetten başlayarak piksel başına örnek sayısı 1, fotometrik yorum `MONOCHROME2` (0 siyahtır), satırlar 8, sütunlar 8, ayrılan bit 8, saklanan bit 8, en yüksek bit 7 ve piksel gösterimi 0 (işaretsiz) değerlerini taşır. Bu sayılar metin değil, ikili `US` değerleridir.

Son öğe görüntünün kendisidir:

```
000002b0: e07f 1000 4f42 0000 4000 0000 0004 080c  ....OB..@.......
```

`(7FE0,0010)` Pixel Data, VR `OB`, uzunluk 64, 688. ofsette başlar; pikseller 700. ofsetten 763. ofsete kadar uzanır. Yani 764 byte'ın 700'ü, 64 byte'lık görüntüyü tanımlar.

## NITF: sabit kutulu bir form

NITF 2.1 dosyası profil adı ve sürümüyle, ASCII olarak başlar:

```
00000000: 4e49 5446 3032 2e31 3030 3342 4630 3146  NITF02.1003BF01F
00000010: 414e 4154 4f4d 5920 2032 3032 3630 3130  ANATOMY  2026010
00000020: 3130 3030 3030 3046 696c 6520 416e 6174  1000000File Anat
```

Bir alanın nerede bittiğini gösteren hiçbir işaret yoktur: genişlikleri belirtim sabitler, okuyucu sayar.

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | Dosya profili adı | [`NITF`](/tr/magic/4e-49-54-46/) |
| 4 | 5 | Dosya sürümü | `02.10` |
| 9 | 2 | Karmaşıklık düzeyi | `03`, en fazla 2048 × 2048 px, 50 MB'tan küçük |
| 11 | 4 | Standart türü | `BF01` |
| 15 | 10 | Kaynak istasyon | `FANATOMY` |
| 25 | 14 | Dosya tarihi ve saati | `20260101000000` |
| 39 | 80 | Dosya başlığı metni | `File Anatomy NITF sample` |
| 119 | 1 | Güvenlik sınıfı | `U`, tasnif dışı |

Kullanılmayan metin boşlukla (`0x20`) doldurulur. Güvenlik bloğu 119. ofsetten 285. ofsete kadar uzanan 167 byte'tır: sınıf, kod sözcükleri, dağıtım ve gizliliği kaldırma alanları. Gizli olmayan bir dosyada bile hiç atlanmaz. NATO'nun NSIF 1.0 formatı aynı düzeni `NSIF01.00` ile kullanır.

## Başlıktaki tek ikili alan ve bölüm tablosu

Kopya numarası `00000`, kopya sayısı `00000` ve şifreleme `0` alanlarından sonra 297. ofsette `00 00 00` durur: arka plan rengi, tamamı ASCII olan bir başlığın içinde üç ikili byte. Ardından kaynak adı `File Anatomy` gelir. 342. ofsette başlık, tanımdan düzene geçer:

```
00000150: 2020 2020 2020 3030 3030 3030 3030 3039        0000000009
00000160: 3037 3030 3034 3034 3030 3130 3030 3433  0700040400100043
00000170: 3930 3030 3030 3030 3036 3430 3030 3030  9000000006400000
```

| Ofset | Boyut | Alan | Değer |
|---|---|---|---|
| 342 | 12 | Dosya uzunluğu | `000000000907` |
| 354 | 6 | Başlık uzunluğu | `000404` |
| 360 | 3 | Görüntü bölümleri | `001` |
| 363 | 6 | Görüntü alt başlık uzunluğu | `000439` |
| 369 | 10 | Görüntü uzunluğu | `0000000064` |
| 379–393 | 3'er | Grafik, ayrılmış, metin, DES ve ayrılmış uzantı bölümleri | `000` |

Bunlar ASCII ondalık rakamlardır ve hiçbiri bir ofset değildir. Bir bölüm ([segment](/tr/glossary/segment/)) uzunluklar toplanarak bulunur: görüntü alt başlığı başlık uzunluğunda, 404. ofsette, verisi ise 404 + 439 = 843. ofsette başlar. Dosya uzunluğu olan 907 de 843 + 64'tür.

## Görüntü alt başlığı

404. ofsette `IM`, görüntü alt başlığını açar; görüntü kimliği `SAMPLE001`'dir. Alt başlık, 167 byte'lık güvenlik bloğunu bu tek görüntü için yineler, sonra çözücünün ihtiyaç duyduklarını verir:

```
000002f0: 3849 4e54 4d4f 4e4f 2020 2020 5649 5320  8INTMONO    VIS 
00000300: 2020 2020 3038 5220 304e 4331 4d20 2020      08R 0NC1M   
```

Satırlar ve sütunlar `00000008`'dir (737. ve 745. ofsetler). Ardından piksel değer türü `INT`, gösterim `MONO`, kategori `VIS` (görünür ışık), piksel başına 8 bit, hizalama `R`, sıkıştırma `NC` (sıkıştırmasız; `C3` JPEG, `C8` JPEG 2000 demektir) ve 1 bant gelir. Sonra görüntü kipi `B` ve tek bir 8 × 8 blok yer alır. Pikseller 843. ofsetten dosyanın sonuna kadar uzanır.

## Sık sorulan sorular

### DICOM dosyası neden 128 sıfır byte ile başlar?

Önsöz uygulamaların kullanımı içindir ve kullanılmadığında sıfırlarla doludur. Okuyucu onu atlar ve 128. ofsette `DICM` arar. Bazı dosyalar oraya bir TIFF başlığı koyar.

### DICOM'da VR nedir?

Değer gösterimi (value representation): bir öğenin türünü veren iki ASCII harf. Örneğin UID'ler için `UI`, işaretsiz 16 bit sayılar için `US`, kişi adları için `PN`, ham byte'lar için `OB`.

### NITF dosyasında görüntü nasıl bulunur?

Dosya başlığındaki uzunluklar toplanır: görüntü alt başlığı başlık uzunluğunda (404) başlar, pikseller 439 byte sonra, 843. ofsette.

### NITF dosyası metin mi, ikili mi?

Başlıklar, boşluk ya da sıfırla doldurulmuş sabit genişlikli ASCII alanlardır. Dosya başlığında yalnızca 3 byte'lık arka plan rengi ikilidir; görüntü alt başlıkları, varsa ikili arama tablolarını ekler. Her alt başlıktan sonra gelen görüntü verisi ise ham ya da sıkıştırılmış ikili veridir.
