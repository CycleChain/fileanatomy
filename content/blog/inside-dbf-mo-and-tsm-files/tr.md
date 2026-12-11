---
title: DBF, MO ve TSM dosyalarının içi: üç ayrı arama yolu
description: DBF bir kaydı aritmetikle, gettext MO dosyası ikili arama ya da hash tablosuyla, InfluxDB TSM dosyası ise alt bilgiden bulunan bir dizinle bulur.
date: 2026-12-11
tags: dbf, dbase, mo, gettext, tsm, influxdb, veritabanları, arama
formats: dbf, mo, tsm
---

Bir veritabanı dosyasının veriyi saklamaktan başka bir işi daha vardır: onu yeniden bulmak. [SQLite](/tr/sqlite/) bunu bir [B-ağacı](/tr/glossary/b-tree/) ile yapar: dosya sabit boyutlu [sayfalara](/tr/glossary/page/) bölünür ve arama kök sayfadan bir yaprağa doğru iner.

Daha küçük üç dosya aynı sorunu çok daha az düzenekle çözer. dBASE'in [DBF](/tr/dbf/) tablosu bir kaydın yerini hesaplar. gettext'in [MO](/tr/mo/) kataloğu dizelerini sıralar ve bir hash tablosu ekler. InfluxDB'nin [TSM](/tr/tsm/) dosyası sıkıştırılmış zaman bloklarını art arda dizer ve dizini sona koyar. Örnekler 202, 342 ve 185 byte'tır.

## DBF: başlık, alan dizisi, sonra sabit genişlikte satırlar

DBF dosyası 32 byte'lık bir başlıkla açılır. Tüm sayılar little-endian'dır (bkz. [byte sırası](/tr/glossary/endianness/)).

```
00000000: 037e 0c0b 0300 0000 8100 1800 0000 0000  .~..............
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 1 | Sürüm | `0x03`, dBASE III, memo yok |
| 1 | 3 | Son güncelleme | `7E 0C 0B`: 1900 + 126, 12. ay, 11. gün, yani 2026-12-11 |
| 4 | 4 | Kayıt sayısı | 3 |
| 8 | 2 | Başlık uzunluğu | 129 |
| 10 | 2 | Kayıt uzunluğu | 24 |

Başlıktan sonra her sütun için bir tane olmak üzere 32 byte'lık alan tanımlayıcılarından oluşan bir dizi gelir. Her tanımlayıcıda sıfırlarla doldurulmuş 11 byte'lık bir ad, 11. ofsette 1 byte'lık tür ve 16. ofsette 1 byte'lık uzunluk bulunur. İlki `NAME`, türü `C` (karakter), uzunluğu 10:

```
00000020: 4e41 4d45 0000 0000 0000 0043 0000 0000  NAME.......C....
00000030: 0a00 0000 0000 0000 0000 0000 0000 0000  ................
```

64 ve 96. ofsetlerdeki sonraki ikisi `COUNT` (`N`, sayısal, 5) ve `DATE`'tir (`D`, tarih, 8). 128. ofsetteki `0D` byte'ı diziyi bitirir. Böylece 32 + 3 × 32 + 1 = 129 eder; bu da başlık uzunluğudur.

## DBF'de arama bir çarpma işlemidir

Her kaydın genişliği aynıdır: 1 byte'lık silme işareti artı sütun uzunlukları, yani 1 + 10 + 5 + 8 = 24. Bu yüzden *n*. kayıt (1'den sayarak) 129 + (*n* − 1) × 24 ofsetinde başlar. 3. satıra ulaşmak için dizin gerekmez: 129 + 48 = 177.

```
00000080: 0d20 4279 7465 2020 2020 2020 2020 2034  . Byte         4
00000090: 3232 3032 3631 3231 312a 4e69 6262 6c65  220261211*Nibble
000000a0: 2020 2020 2020 2020 3732 3032 3630 3130          72026010
000000b0: 3120 576f 7264 2020 2020 2020 2020 3132  1 Word        12
000000c0: 3831 3938 3330 3630 371a                 819830607.
```

Her değer ASCII metindir: `NAME` sağdan, `COUNT` soldan boşlukla doldurulur, `DATE` ise `YYYYMMDD` biçimindedir. 129. ofsetteki 1. kayıt `Byte`, 42, 2026-12-11 okunur; 153. ofsetteki 2. kayıtta silinmiş olarak işaretli `Nibble`, 177. ofsetteki 3. kayıtta `Word`, 128, 1983-06-07 vardır.

Bir satırı silmek yalnızca ilk byte'ını `*` (`2A`) yapar. Byte'lar, bir "pack" işlemi dosyayı yeniden yazana kadar yerinde kalır; bu yüzden silinmiş satırlar çoğu zaman kurtarılabilir. Dosya, 201. ofsetteki eski DOS dosya sonu byte'ı `1A` ile biter. Bir satırı numarasıyla değil de değeriyle bulmak için ya tüm tabloyu taramak ya da ayrı bir dizin dosyası (`.ndx`, `.mdx`) gerekir.

## MO: iki sıralı tablo ve bir hash tablosu

gettext MO dosyası özgün dizeleri çevirilerine eşler. 28 byte'lık başlığı yedi tane 32 bitlik sayıdan oluşur:

```
00000000: de12 0495 0000 0000 0400 0000 1c00 0000  ................
00000010: 3c00 0000 0500 0000 5c00 0000 0000 0000  <.......\.......
```

| Ofset | Alan | Değer |
|---|---|---|
| 0 | Sihirli sayı | [`DE 12 04 95`](/tr/magic/de-12-04-95/), `0x950412DE` olarak okunur |
| 4 | Revizyon | 0 |
| 8 | Dize sayısı | 4 |
| 12 | Özgün tablo ofseti | `0x1C` (28) |
| 16 | Çeviri tablosu ofseti | `0x3C` (60) |
| 20 | Hash tablosu boyutu | 5 yuva |
| 24 | Hash tablosu ofseti | `0x5C` (92) |

İki tablonun her biri, her dize için bir uzunluk ve bir ofset tutar; girdi başına 8 byte. Özgün dizeler byte değerine göre sıralıdır ve özgün tablodaki *i*. girdi, çeviri tablosundaki *i*. girdiye karşılık gelir:

| Sıra | Özgün (ofset) | Çeviri (ofset) |
|---|---|---|
| 0 | `""` (`0x70`) | PO başlığı, 170 byte (`0x8B`) |
| 1 | `Hello` (`0x71`) | `Merhaba` (`0x136`) |
| 2 | `Open file` (`0x77`) | `Dosya aç` (`0x13E`) |
| 3 | `Thank you` (`0x81`) | `Teşekkürler` (`0x148`) |

Uzunluklar [boş sonlandırıcıyı](/tr/glossary/null-terminator/) saymaz, ama her dizenin sonunda bir tane vardır. `Teşekkürler` 11 karakter ve 13 byte'tır, çünkü `ş` ve `ü` UTF-8'de ikişer byte tutar. Karakter kümesi boş dizenin çevirisinden gelir: `Content-Type: text/plain; charset=UTF-8` satırını taşıyan PO başlığı.

## MO'da arama: ikili arama ya da hash

Özgün dizeler sıralı olduğu için okuyucu özgün tabloda ikili arama yapabilir. 92. ofsetteki hash tablosu daha hızlıdır. Beş yuvası 1, 3, 4, 2 ve 0 değerlerini tutar: dizenin sıra numarasının 1 fazlası ya da boş yuva için 0.

Hash işlevi klasik PJW hash'idir. Başlangıç yuvası hash'in 5'e göre modudur, adım ise 1 + hash'in 3'e göre modudur. `Thank you` dizesinin hash'i 139.273.861'dir: başlangıç yuvası 1, adım 2. 1 numaralı yuvada `Open file`, 3 numaralı yuvada `Hello`, 0 numaralı yuvada `""` vardır; dize böylece dördüncü denemede 2 numaralı yuvaya düşer. Yuva yalnızca yer gösterdiği için her denemede dize karşılaştırılır.

## TSM: önce bloklar, en sonda dizin

InfluxDB TSM dosyası zaman serisi saklar. Başlığı yalnızca 5 byte'tır: [`16 D1 16 D1`](/tr/magic/16-d1-16-d1/) ve sürüm 1. Sayılar big-endian'dır.

```
00000000: 16d1 16d1 01f6 e256 5500 0b2a 1886 7251  .......VU..*..rQ
00000010: edfa 0000 0104 1040 2900 0000 0000 006e  .......@)......n
```

Başlıktan sonra gelen her blok, verisinin [CRC-32](/tr/glossary/crc-32/) değeriyle (burada `0xF6E25655`) başlar; ardından bir tür byte'ı (0 = float), zaman damgalarının [varint](/tr/glossary/varint/) uzunluğu (11), zaman damgaları ve değerler gelir. Noktalar eşit aralıklı olduğu için zaman damgaları run-length kodlamasıyla sıkıştırılır:

| Ofset | Alan | Değer |
|---|---|---|
| 11 | Zaman damgası kodlaması | `0x2A`: RLE, ölçek 10^10 ns |
| 12 | İlk zaman damgası | `0x18867251EDFA0000` ns, 2026-01-01T00:00:00Z |
| 20 | Aralık | 1 × 10^10 ns = 10 sn |
| 21 | Zaman damgası sayısı | 4 |
| 22 | Değer kodlaması | `0x10`: Gorilla XOR float, ardından 23 byte |

46. ofsetteki ikinci blok, 60 saniye arayla beş tamsayıyı RLE değerlerle saklar.

## TSM dizini alt bilgiden bulunur

Son 8 byte alt bilgidir: dizin ofseti.

```
000000b0: 1c00 0000 0000 0000 4a                   ........J
```

`0x4A`, 74 eder. Oradan itibaren her seri anahtarı için anahtara göre sıralı bir dizin girdisi gelir:

| Alan | `cpu,host=a#!~#usage` | `mem,host=a#!~#used` |
|---|---|---|
| Blok türü | 0 (float) | 1 (tamsayı) |
| En erken zaman | 2026-01-01T00:00:00Z | 2026-01-01T00:00:00Z |
| En geç zaman | 2026-01-01T00:00:30Z | 2026-01-01T00:04:00Z |
| Blok ofseti | 5 | 46 |
| Blok boyutu | 41 | 28 |

Anahtar, seri anahtarını (ölçüm ve etiketler) ve alan adını `#!~#` ile birleştirir. Bir sorgu anahtarlar üzerinde ikili arama yapar, sonra yalnızca en erken ve en geç zamanı kendi aralığıyla örtüşen blokları okur.

## Tek soruya üç yanıt

| | DBF | MO | TSM | SQLite |
|---|---|---|---|---|
| Neyle aranır | satır numarası | dize | anahtar ve zaman | anahtar |
| Yöntem | ofset aritmetiği | ikili arama ya da hash | sıralı dizin, sonra blok | B-ağacı sayfaları |
| Dizinin yeri | yok (ayrı dosya) | başta | sonda | sayfalara dağılmış |

## Sık sorulan sorular

### DBF dosyasında neden sihirli sayı yok?

dBASE hiçbir zaman bir sihirli sayı tanımlamadı. İlk byte `0x03` (memo'suz dBASE III) gibi bir sürümdür, sonraki üç byte bir tarihtir.

### gettext bir MO dosyasının big-endian olduğunu nasıl anlar?

Sihirli sayıdan. Little-endian bir sayı olarak okunan `DE 12 04 95`, `0x950412DE` eder. Big-endian bir dosya `95 04 12 DE` saklar ve bu byte'lar little-endian okununca `0xDE120495` çıkar; gettext o zaman her başlık ve tablo değerinin byte sırasını çevirir.

### TSM dizini neden dosyanın sonunda?

Yazıcı önce sıkıştırılmış blokları akıtır ve ofsetlerini ancak o zaman bilir. Dizini onlardan sonra yazar ve dizin ofsetini son 8 byte'a koyar. ZIP de [merkezi dizini](/tr/glossary/central-directory/) ile aynısını yapar.
