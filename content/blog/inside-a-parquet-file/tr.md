---
title: Bir Parquet dosyasının içi: alt bilgi, satır grubu, sayfa
description: Parquet dosyası son 8 byte’ından okunur. 1.667 byte’lık örnekte Thrift alt bilgisinden satır gruplarına, sayfalara ve değerlere adım adım gidiyoruz.
date: 2026-12-26
tags: Parquet, sütun tabanlı biçim, Thrift, satır grubu, CSV
formats: parquet
---

Parquet dosyası, sütun sütun saklanan bir tablodur. Önce veri, en sonda da verinin tarifi gelir; bu tarife alt bilgi (footer) denir. Bu yüzden okuyucu dosyanın sonundan başlar, her sütunun yerini öğrenir ve yalnızca ihtiyaç duyduğu sütunları okur.

Aşağıdaki byte’lar [Parquet sayfasındaki](/tr/parquet/) örnekten. Örnek 1.667 byte; içinde sekiz sipariş ve dört sütun var: `order_id`, `city`, `amount` ve `day`. Dosyayı Apache Arrow yazdı.

## Parquet dosyası neden sondan okunur?

Çünkü alt bilginin yerini son 8 byte söyler. Bunlar 4 byte’lık bir uzunluk ile `PAR1` harfleridir:

```
00000670: 001c 0000 1c00 001c 0000 007e 0300 0050  ...........~...P
00000680: 4152 31                                  AR1
```

Uzunluk 0x67B konumunda başlar: `7E 03 00 00`, little-endian olarak 894 eder. Alt bilgi bunun önündeki 894 byte’tır, yani 0x2FD konumunda başlar. Dosyanın ilk 4 byte’ı da `PAR1`’dir, ama yalnızca biçimi tanıtır.

| Ofset | Boyut | Alan |
| :--- | :--- | :--- |
| 0 | 4 | [`PAR1`](/tr/magic/50-41-52-31/) |
| 4 | değişir | Bütün sütun parçalarının sayfaları, ardından isteğe bağlı dizinler |
| dosya boyutu − 8 − uzunluk | uzunluk | Alt bilgi, bir Thrift yapısı |
| dosya boyutu − 8 | 4 | Alt bilginin uzunluğu, little-endian |
| dosya boyutu − 4 | 4 | `PAR1` |

Bu sıra, dosyanın tek geçişte yazılmasını sağlar. Program boyutları ve ofsetleri veriyi yazmadan bilemez, bu yüzden onları en sona yazar. [ZIP de merkezi diziniyle aynısını yapar](/tr/blog/why-zip-is-read-from-the-end/). Bedeli de aynıdır: yarım kalan bir dosya, içindekiler tablosunu kaybeder.

## Satır grupları, sütun parçaları ve sayfalar

Tablo iki kez bölünür. Önce satırların yatay dilimleri olan satır gruplarına (row group), sonra her satır grubu sütun başına bir sütun parçasına (column chunk) ayrılır. Sütun parçası sayfalardan (page) oluşur. Sayfa, tek seferde sıkıştırılan ve okunan en küçük parçadır.

Örnekte dörder satırlık iki satır grubu var. Bu, sekiz sütun parçası eder. Parçalar 4. ofsetten başlayarak art arda gelir: önce 1-4 arası satırların `order_id`, `city`, `amount` ve `day` sütunları, sonra 5-8 arası satırların aynı dört sütunu. Gerçek dosyalarda bir grupta çok daha fazla satır bulunur. Belirtim 512 MB ile 1 GB arasında satır grupları ve 8 KB’lık sayfalar önerir.

## Byte byte alt bilgi

Alt bilgi, Apache Thrift’in compact protokolüyle yazılmış `FileMetaData` adlı bir yapıdır. İçinde alan adı yoktur. Her alan tek bir byte ile başlar: üst yarısı önceki alan numarasına uzaklığı, alt yarısı türü verir. Adlar, belirtimdeki `parquet.thrift` dosyasından gelir.

```
000002f0: 0000 191c 16a2 0615 5216 0000 0015 0419  ........R.......
00000300: 5c35 0018 0673 6368 656d 6115 0800 1504  \5...schema.....
00000310: 2500 1808 6f72 6465 725f 6964 0015 0c25  %...order_id...%
```

0x2FD konumundan itibaren şöyle okunur:

- `15 04`: bir sonraki alan, yani 1. alan. 5 türü 32 bitlik tamsayıdır. Değeri 2, yani sürüm. Tamsayılar zigzag kodlanır; 2’nin 4 olarak saklanması bundandır.
- `19 5C`: 2. alan, 9 türü, yani liste. `5C`, 12 türünden, yani yapı olan 5 öğe demektir. Bu, şemadır.
- `35 00`: ilk şema öğesinin 3. alanı olan `repetition_type`; değeri REQUIRED.
- `18 06` ve altı harf: 4. alan, 6 byte’lık metin, `schema`. Kökün adıdır.
- `15 08`: 5. alan, alt öğe sayısı, 4. Ardından `00` öğeyi bitirir.

Sonraki öğe 0x30E konumunda `15 04` ile başlar: tür 2, yani INT64. Adı `order_id`. Sütun ağacı düz bir liste olarak saklanır; ağacın nasıl yeniden kurulacağını alt öğe sayıları söyler.

Şemadan sonra satır grupları gelir. Her biri sütun parçalarını sıkıştırma yöntemi, boyutlar, ofsetler ve istatistiklerle listeler. `order_id` için olan kısım şu:

```
00000360: 6572 5f69 6415 0016 0816 6e16 6e26 083c  er_id.....n.n&.<
00000370: 1808 ec03 0000 0000 0000 1808 e903 0000  ................
```

`15 00` sıkıştırma yöntemidir: UNCOMPRESSED. `16 08` 4 değer demektir. İki kez geçen `16 6E`, sıkıştırmadan önce ve sonra 55 byte’ı gösterir. `26 08` ise ilk veri sayfasının ofsetidir: 4. Ardından istatistikler gelir. En büyük değer `EC 03`, yani 1004; en küçük değer `E9 03`, yani 1001. 1007 numaralı siparişi arayan bir sorgu bu satır grubunu hiç okumadan atlayabilir.

## Dört sayılık bir sayfa

4. ofsette sayfanın kendisi durur; onun da önünde bir Thrift yapısı var:

```
00000000: 5041 5231 1500 1540 1540 1599 8394 9e0c  PAR1...@.@......
00000010: 1c15 0815 0015 0615 0600 00e9 0300 0000  ................
00000020: 0000 00ea 0300 0000 0000 00eb 0300 0000  ................
```

| Ofset | Byte’lar | Alan |
| :--- | :--- | :--- |
| 0x04 | `15 00` | Tür, veri sayfası |
| 0x06 | `15 40` | Açılmış boyut, 32 |
| 0x08 | `15 40` | Sıkıştırılmış boyut, 32 |
| 0x0A | `15 99 83 94 9E 0C` | Sayfa verisinin CRC-32 değeri |
| 0x10 | `1C` | Veri sayfası başlığı, bir yapı |
| 0x11 | `15 08` | Değer sayısı, 4 |
| 0x13 | `15 00` | Kodlama, PLAIN |
| 0x15 | `15 06` | Tanım düzeylerinin kodlaması, RLE |
| 0x17 | `15 06` | Tekrar düzeylerinin kodlaması, RLE |
| 0x19 | `00 00` | İki yapının bitişi |

Değerler 0x1B konumunda başlar: `E9 03 00 00 00 00 00 00` 1001’dir; ardından 8’er byte ile 1002, 1003 ve 1004 gelir. Sağlama isteğe bağlıdır. Arrow onu yalnızca istenirse yazar ve yalnızca istenirse denetler.

## Sözlükler ve null değerler

Tekrarlanan metin bir kez saklanır. `city` sütununun parçası Ankara, Izmir ve Bursa değerlerini tutan bir sözlük sayfasıyla başlar. Ardından gelen veri sayfasına 4 byte yeter:

```
00000080: 0000 0203 8400 1500 153c 153c 15b0 9f82  .........<.<....
```

0x82 konumundaki `02`, bir sözlük numarasının genişliğidir: 2 bit. `03` sekiz paketli değerin geldiğini söyler, `84 00` da onları taşır: 0, 1, 0, 2, gerisi dolgu. Yani Ankara, Izmir, Ankara, Bursa.

Null değerler, değerlerin arasında yer kaplamaz. Üçüncü tutar eksiktir; bu yüzden sayfasında 1, 1, 0, 1 tanım düzeyleri ve yalnızca üç sayı bulunur.

## Parquet ve CSV karşılaştırması

Parquet, satır sayısı çok olunca işe yarar. Sekiz sipariş için CSV dosyasına 256 byte yeter, Parquet ise 1.667 byte tutar; çünkü dosyanın çoğu üst veridir. Sonra aynı sütunlarla 200.000 rastgele sipariş ürettik ve Arrow’un varsayılan ayarlarıyla, yani Snappy sıkıştırmasıyla yazdık:

| Dosya | Byte |
| :--- | :--- |
| CSV | 6.518.974 |
| Parquet | 1.620.590 |
| Parquet dosyasında yalnızca `amount` sütunu | 468.788 |

`amount` sütununu toplamak için CSV dosyasının tamamı okunur; Parquet dosyasından okunan ise bunun %7’si kadardır. Parquet türleri de saklar: 1001 bir sayıdır, 2026-12-01 bir tarihtir. CSV’nin iki üstünlüğü var: her metin düzenleyicide açılır ve sonuna satır eklenebilir. Parquet dosyasının ise yeniden yazılması gerekir.

## Sık sorulan sorular

### Parquet dosyası hangi byte’larla başlar?

`50 41 52 31`, yani `PAR1` harfleriyle. Dosya aynı 4 byte ile biter. İki yerde de `PARE` varsa alt bilgi şifrelidir.

### “Parquet magic bytes not found in footer” hatası ne demek?

Son 4 byte `PAR1` değil demektir. Çoğunlukla indirme ya da dosyayı yazan program yarıda kesilmiştir. Dosyayı yeniden alın: alt bilgi olmadan okuyucular sütunları bilemez.

### Dosyanın tamamı mı sıkıştırılır?

Hayır. Her sayfa ayrı ayrı, sütun başına seçilen bir yöntemle sıkıştırılır. Alt bilgi ve sayfa başlıkları hiç sıkıştırılmaz. Ayrıntılar [dosyaların içindeki sıkıştırma](/tr/blog/compression-inside-files/) yazısında.

### Şemayı Python olmadan görebilir miyim?

Evet. Dosyayı [Parquet sayfasında](/tr/parquet/) açın. Alt bilgi tarayıcıda çözülür, hiçbir şey yüklenmez.
