---
title: UDF disk kalıbı nasıl çalışır: 256. sektörden dosyaya
description: UDF, DVD ve Blu-ray'in dosya sistemidir. 132.096 byte'lık bir örneği BEA01'den çapaya, bölüme, kök dizine ve bir metin dosyasına kadar okuyoruz.
date: 2026-12-22
tags: udf, iso, disk kalıbı, dvd, blu-ray, dosya sistemi, ecma-167
formats: udf, iso
---

Bir `.iso` dosyası her zaman ISO 9660 taşımaz. DVD ve Blu-ray kalıpları tek başına ya da [ISO 9660](/tr/iso/) ile birlikte [UDF](/tr/udf/), yani Universal Disk Format taşır. UDF, ECMA-167 standardının üzerine yazılmış kurallardan oluşur. Okuyucu bir dosyaya, her biri sonrakinin yerini söyleyen bir tanımlayıcı zinciriyle ulaşır.

Örnek bu site için yazıldı: UDF 2.01, 512 byte'lık 258 [sektör](/tr/glossary/sector/), toplam 132.096 byte. DVD'ler 2.048 byte'lık sektörler kullanır, ama zincir aynıdır.

## Adım 1: diskte ne var

İlk 32.768 byte sisteme aittir. Ardından birim tanıma dizisi gelir:

```
00008000: 0042 4541 3031 0100 0000 0000 0000 0000  .BEA01..........
00008800: 004e 5352 3033 0100 0000 0000 0000 0000  .NSR03..........
00009000: 0054 4541 3031 0100 0000 0000 0000 0000  .TEA01..........
```

[`BEA01`](/tr/magic/42-45-41-30/) alanı açar, `TEA01` kapatır. Asıl bilgi `NSR03`'tür: ECMA-167'nin üçüncü baskısına uyan bir dosya sistemi, yani UDF 2.00 ya da sonrası. UDF 1.02 ve 1.50 `NSR02` yazar.

Bir ISO 9660 kalıbında aynı yerde başka byte'lar vardır. ISO örneğinin ilk tanımlayıcısı şöyle başlar:

```
00008000: 0143 4430 3031 0100 4150 504c 4520 494e  .CD001..APPLE IN
```

[`CD001`](/tr/magic/43-44-30-30/) ISO 9660 demektir. Bir diskte ikisi birden olabilir: önce `CD001`, sonraki sektörlerde `BEA01`, `NSR02` ve `TEA01`. Buna UDF köprü diski (bridge) denir.

## Adım 2: 256. sektördeki çapa

Bu dizide adres yoktur, ama sonraki yer sabittir: 256. sektör. Sektör boyutu henüz bilinmez; bu yüzden okuyucu dener. 2.048 byte ile ofset 0x80000 olurdu; bu, dosyanın sonunun ötesidir. 512 byte ile 0x20000'dir:

```
00020000: 0200 0300 bf00 0100 a91e f001 0001 0000  ................
00020010: 0020 0000 5000 0000 0020 0000 6000 0000  . ..P.... ..`...
```

İlk 16 byte bir etikettir. Her UDF tanımlayıcısı bir etiketle başlar:

| Ofset | Byte'lar | Anlamı |
|---|---|---|
| 0 | `02 00` | etiket 2: çapa |
| 2 | `03 00` | tanımlayıcı sürümü 3 |
| 4 | `BF` | [sağlama](/tr/glossary/checksum/): diğer 15 byte'ın toplamı |
| 6 | `01 00` | seri numarası |
| 8 | `A9 1E` | etiketten sonraki byte'ların CRC-16 değeri |
| 10 | `F0 01` | CRC'nin kapsadığı uzunluk: 496 |
| 12 | `00 01 00 00` | etiketin bulunduğu sektör: 256 |

Sayılar [little-endian](/tr/glossary/endianness/)'dır. Etiket kendi sektörünü yazar; okuyucu böylece 512'nin doğru boyut olduğunu anlar.

Etiketten sonra iki uzunluk ve konum çifti gelir. Ana tanımlayıcı dizisi `50 00 00 00` = 80. sektörden, yani 0xA000'den başlayan 8.192 byte'tır. Yedek dizi aynı uzunluktadır ve 96. sektörden başlar. İlki çizilmiş bir disk için ikinci bir kopyadır.

UDF çapanın kendisini de en az iki kez ister; şu üç yerin ikisinde: 256. sektör, son sektör N ve N - 256. Örnekte 256. ve 257. sektörlerdedir; 257 son sektördür.

## Adım 3: birim ve bölümü

0xA000'deki birincil birim tanımlayıcısı birimin adını verir:

```
0000a010: 0100 0000 0000 0000 0846 494c 4520 414e  .........FILE AN
0000a020: 4154 4f4d 5900 0000 0000 0000 0000 0000  ATOMY...........
```

`FILE ANATOMY`'den önceki `08` her UDF metninde bulunur. Karakter başına 8 bit demektir. Onaltılık `10`, yani 16 bit, ad bunu gerektirdiğinde kullanılır; bu örnekteki `güneş.txt` gibi.

0xA400'deki bölüm tanımlayıcısı dosyaların nerede durduğunu söyler:

```
0000a4b0: 0000 0000 0000 0000 0400 0000 8000 0000  ................
0000a4c0: 8000 0000 002a 4669 6c65 2041 6e61 746f  .....*File Anato
```

`04 00 00 00` erişim türüdür: üzerine yazılabilir. Bölüm `80 00 00 00` = 128. sektörde başlar ve 128 sektör uzunluğundadır. 128 × 512 = 0x10000. Buradan sonra konumlar bölümün içindeki blok numaralarıdır: 0. blok 0x10000'dedir.

0xA600'deki mantıksal birim tanımlayıcısı ikisini bağlar ve sonraki adresi verir:

```
0000a6f0: 0102 0000 0000 0000 0004 0000 0100 0000  ................
```

`01 02` UDF sürümüdür: 2.01. Son sekiz byte 1.024 uzunluğunu ve 1. bloğu verir. Dosya kümesi tanımlayıcısı oradadır, yani 0x10200'de.

## Adım 4: kök dizin

Dosya kümesi tanımlayıcısındaki önemli adres 0x10390'dadır:

```
00010390: 0002 0000 0300 0000 0000 0000 0000 0000  ................
```

3. blokta 512 byte, yani 0x10600. Burası kök dizinin dosya kaydıdır. Dosya kaydı Unix'teki inode'a benzer: boyutu, zamanları, sahibi, izinleri ve verinin yerini tutar, adı tutmaz. Bu kayıt 4. blokta, 0x10800'de 132 byte olduğunu söyler.

Dizin, dosya tanıtıcılarından oluşan bir listedir. Buradaki üçüncüsü şudur:

```
00010850: 6f63 7300 0101 0300 ec00 0100 ccf6 2000  ocs........... .
00010860: 0400 0000 0100 000a 0002 0000 0b00 0000  ................
00010870: 0000 0000 1300 0000 0000 0868 656c 6c6f  ...........hello
00010880: 2e74 7874 0000 0000 0000 0000 0000 0000  .txt............
```

0x10854'te `01 01`, yani 257 etiketiyle başlar. 0x10867'deki `0A`, baştaki `08` ile birlikte adın uzunluğudur: on byte. `0B 00 00 00` 11. bloktur, yani `hello.txt` dosyasının kaydı. 0x10000 + 11 × 512 = 0x11600.

Uzunluktan önceki byte, 0x10866'daki `00`, özellikleri tutar. Bit 1 dizini, bit 2 silinmiş dosyayı işaretler. [UDF sayfasındaki](/tr/udf/) UDF 1.02 hazır örneğinin dizininde silinmiş `old.txt` adı hâlâ durur.

## Adım 5: dosya

0x11600'deki dosya kaydının etiketi 266'dır: genişletilmiş dosya kaydı. Verisi 25 byte'tır. UDF küçük bir dosyanın verisini kaydın içinde, sabit alanlardan sonra tutabilir:

```
000116d0: 0000 0000 1900 0000 4865 6c6c 6f20 6672  ........Hello fr
000116e0: 6f6d 2061 2055 4446 2076 6f6c 756d 652e  om a UDF volume.
```

`19 00 00 00` 25'tir; metin 0x116D8'de başlar. Daha büyük dosyalarda bunun yerine bir kapsam listesi, yani uzunluk ve blok çiftleri bulunur. `docs/notes.md` dosyasında bir tane vardır: 0x11000'de 994 byte.

Bütün yol buydu: 256. sektör, 0xA000, 0x10200, 0x10600, 0x10800, 0x11600. [UDF sayfasının](/tr/udf/) İçerik sekmesi bu yolu her dosya için izler; Aç düğmesi dosyayı gösterir.

## Basit resmin bittiği yer

Üç bölüm türü, blok numarasıyla sektör arasına bir tablo koyar:

- **Sanal (virtual)**, UDF 1.50, bir kez yazılan diskler için. Değişen dosya kaydı yeni bir yere yazılır; diskin sonundaki sanal ayırma tablosu hangi kopyanın güncel olduğunu söyler.
- **Yedeklenebilir (sparable)**, yıpranan yeniden yazılabilir diskler için. Yedekleme tablosu bozuk blok paketlerini yedeklerine taşır.
- **Meta veri (metadata)**, UDF 2.50. Dosya kayıtları ve dizinler tek bir dosyada bir arada durur; isteğe bağlı bir ayna kopyası olabilir.

UDF sayfasında her biri için bir hazır örnek vardır.

## Sık sorulan sorular

### .iso dosyamda neden CD001 yok?

Büyük olasılıkla ISO 9660 olmadan UDF'dir. 32769 ofsetinde `BEA01` arayın. İkisi de yoksa dosya kesilmiş, sıkıştırılmış ya da başka türden bir kalıp olabilir.

### DVD-Video diski hangi UDF sürümünü ister?

1.02. UDF belirtimi, DVD oynatıcıların bu sürümü beklediğini ve ISO 9660'ı değil yalnızca UDF'yi desteklemelerinin yettiğini söyler. Filmler `VIDEO_TS` dizinindedir.

### 256. sektör bozulursa veri kurtarılabilir mi?

Çoğu zaman evet. İkinci bir çapa son sektörde ya da ondan 256 sektör öncededir ve aynı tanımlayıcılara götürür. Ana tanımlayıcıların da yedek kopyası vardır. Dosya kayıtlarının ise, aynası olan bir meta veri bölümü dışında, normalde yedeği yoktur.
