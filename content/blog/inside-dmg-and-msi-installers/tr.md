---
title: DMG ve MSI kurulum dosyalarının içi, byte byte
description: DMG, sondaki 512 byte'lık koly kapanışından okunur; MSI ise 512 byte'lık başlığı, FAT'ı ve akış dizini olan bir Compound File Binary dosyasıdır.
date: 2026-12-11
tags: dmg, msi, kurulum dosyaları, udif, compound file binary, ole2
formats: dmg, msi
---

Yaygın iki masaüstü kurulum dosyası ters uçlardan okunur. macOS'un `.dmg` dosyası sondan okunur: son 512 byte'ı `koly` adlı bir kapanıştır. Windows'un `.msi` dosyası baştan okunur: ilk 512 byte'ı, sektörlerden, bir FAT'tan ve adlandırılmış akışlardan oluşan küçük bir dosya sisteminin Compound File Binary başlığıdır.

Aşağıdaki [DMG örneği](/tr/dmg/) 4.377 byte'tır ve 10 MB'lık bir disk kalıbı taşır. [MSI örneği](/tr/msi/) 3.584 byte'tır ve tek bir veritabanı tablosu taşır.

## DMG: dosyanın başı bir başlık değildir

DMG'nin (UDIF, Universal Disk Image Format) 0. ofsette sihirli sayısı yoktur. Örnek doğrudan sıkıştırılmış veriyle başlar:

```
00000000: 78da 6360 1805 4318 fcfb ff9f 1184 81cc  x.c`..C.........
00000010: 8800 d2b5 87ae 0200 9909 07a2 78da eddd  ............x...
```

`78 DA` bir [zlib](/tr/glossary/zlib/) akışı başlığıdır; ikincisi 28. ofsette başlar. Bunlar disk kalıbının sıkıştırılmış iki parçasıdır ve bunu yalnızca dosyanın sonu söyler.

## koly kapanışı: en sondaki 512 byte

Kapanış 4.377 − 512 = 3.865. ofsette (`0xF19`) başlar. Bir [sektöre](/tr/glossary/sector/) değil, dosyanın sonuna hizalanır.

```
00000f19: 6b6f 6c79 0000 0004 0000 0200 0000 0001  koly............
00000f29: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000f39: 0000 0000 0000 014b 0000 0000 0000 0000  .......K........
00000f49: 0000 0000 0000 0000 0000 0001 0000 0001  ................
00000f59: 62ab 0202 aac8 412c a901 44a0 185e ffe3  b.....A,..D..^..
00000f69: 0000 0002 0000 0020 713e 5893 0000 0000  ....... q>X.....
```

Sayıları big-endian'dır (bkz. [byte sırası](/tr/glossary/endianness/)). [`koly` imzası](/tr/magic/6b-6f-6c-79/) dosya sonundan tam 512 byte önce durmalı ve ardından sürüm 4 gelmelidir.

| Kapanıştaki ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 4 | İmza | `koly` |
| 4 | 4 | Sürüm | 4 |
| 32 | 8 | Veri çatalı uzunluğu | 331 (`0x14B`) |
| 64 | 16 | Bölüt kimliği | `62ab0202…185effe3`, bir [UUID](/tr/glossary/uuid/) |
| 88 | 128 | Veri sağlaması | `0x713E5893` |
| 216 | 8 | XML konumu | `0x14B` (331) |
| 224 | 8 | XML uzunluğu | 3.534 |
| 360 | 128 | Ana sağlama | `0x8B4D18D5` |
| 492 | 8 | Sektör sayısı | 20.569 |

İki [sağlama](/tr/glossary/checksum/) da tür 2, yani [CRC-32](/tr/glossary/crc-32/), ve 128 byte'lık alanlarda durur. Veri sağlaması veri çatalını, ana sağlama ise bölümlerin sağlamalarını kapsar.

## Önce veri çatalı, sonra XML, en son kapanış

Yani 0–330 arası byte'lar veri çatalı, 331–3.864 arası XML özellik listesi, 3.865–4.376 arası kapanıştır. XML'de `resource-fork` → `blkx` altında her bölüm için, `mish` ile başlayan base64 kodlu bir `Data` bloğu taşıyan bir kayıt vardır. Bu blok parça tablosudur: tür, ilk sektör, sektör sayısı ve sıkıştırılmış byte'ların konumu ile uzunluğu. Çözüldüğünde:

| Bölüm | Parça türü | Sektörler | Sıkıştırılmış byte'lar |
|---|---|---|---|
| Master Boot Record (MBR : 0) | `0x80000005` zlib | 0 | 0. ofsette 28 byte |
| (DOS_FAT_12 : 1) | `0x80000005` zlib | 1–57 | 28. ofsette 303 byte |
| (DOS_FAT_12 : 1) | `0x00000002` yok sayılan | 58–20.568 | 0 |

Her tablo `0xFFFFFFFF` türünde bir kayıtla biter. FAT12 biriminin 20.511 boş sektörü hiç byte tutmaz; böylece 10.531.328 byte'lık disk (20.569 × 512) 4.377 byte'a sığar. Öteki DMG çeşitlerinde yalnızca parça türü değişir: `0x80000006` bzip2, `0x80000007` LZFSE, `0x80000008` LZMA.

## MSI: dosyanın içinde bir dosya sistemi

MSI, çoğu zaman OLE2 diye anılan ve 2007 öncesi Office belgelerini de taşıyan Compound File Binary (CFB) kapsayıcısıdır:

```
00000000: d0cf 11e0 a1b1 1ae1 0000 0000 0000 0000  ................
00000010: 0000 0000 0000 0000 3e00 0300 feff 0900  ........>.......
00000020: 0600 0000 0000 0000 0000 0000 0100 0000  ................
```

[`D0 CF 11 E0` imzasından](/tr/magic/d0-cf-11-e0/) sonra little-endian alanlar gelir; 28. ofsetteki byte sırası alanı `FE FF` okunur.

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 0 | 8 | İmza | `D0 CF 11 E0 A1 B1 1A E1` |
| 26 | 2 | Ana sürüm | 3 |
| 28 | 2 | Byte sırası | `FFFE`, little-endian |
| 30 | 2 | Sektör kaydırması | 9, yani 512 byte'lık sektörler |
| 32 | 2 | Mini sektör kaydırması | 6, yani 64 byte'lık mini sektörler |
| 48 | 4 | İlk dizin sektörü | 1 |
| 56 | 4 | Mini akış sınırı | 4.096 |
| 60 | 4 | İlk mini FAT sektörü | 3 |
| 76 | 436 | DIFAT | 109 yuva; ilki 0 |

*n* numaralı sektör, başlıktan sonra (*n* + 1) × 512. byte'ta başlar.

## FAT sektörleri birbirine zincirler

512. ofsetteki 0 numaralı sektör FAT'tır. Her 4 byte'lık kayıt zincirdeki bir sonraki sektörü verir:

```
00000200: fdff ffff 0200 0000 feff ffff feff ffff  ................
00000210: 0500 0000 feff ffff ffff ffff ffff ffff  ................
```

`FFFFFFFD` FAT sektörünün kendisini işaretler, `FFFFFFFE` zinciri bitirir, `FFFFFFFF` boştur. Dizin 1. sektörden 2. sektöre uzanır, 3. sektör mini FAT'tır, 4. ve 5. sektörler mini akıştır. 4.096 byte'tan küçük akışlar mini akışta 64 byte'lık mini sektörler olarak durur ve mini FAT ile zincirlenir; buradaki akışların hepsi böyledir.

## Dizin ve kodlanmış adlar

Dizin 1.024. ofsette 128 byte'lık kayıtlarla başlar: 64 byte'lık UTF-16 ad, bir tür, kırmızı-siyah ağaç bağlantıları, bir CLSID, başlangıç sektörü ve boyut. 0. kayıt olan `Root Entry`, bir Windows Installer veritabanını işaretleyen `{000C1084-0000-0000-C000-000000000046}` CLSID'sini taşır. 2. kaydın adı ise metne benzemez:

```
00000500: 4048 3f3f 7745 6c44 6a3e b244 2f48 0000  @H??wElDj>.D/H..
```

Windows Installer tablo adlarını UTF-16 birimlerine paketler. `0x4840`, tablo işareti olan `!` demektir. `0x3800` ile `0x47FF` arasındaki bir birim, 64 simgelik bir alfabeden (`0-9`, `A-Z`, `a-z`, `.`, `_`) iki karakter taşır. `0x3F3F` için `0x3800` çıkarılınca `0x73F` kalır: alttaki altı bit, 63, `_`; sonraki altı bit, 28, `S` karakteridir. Ad `!_StringPool` olur.

| Kayıt | Çözülmüş ad | Boyut |
|---|---|---|
| 1 | `[5]SummaryInformation` | 296 |
| 2 | `!_StringPool` | 32 |
| 3 | `!_StringData` | 62 |
| 4 | `!_Tables` | 2 |
| 5 | `!Property` | 8 |

## Dizge kimliklerinden oluşan tablolar

`!_StringData` tüm dizgeleri ayırıcı olmadan tutar:

```
00000b80: 5072 6f70 6572 7479 5661 6c75 6550 726f  PropertyValuePro
00000b90: 6475 6374 4e61 6d65 4669 6c65 2041 6e61  ductNameFile Ana
```

Ardından `tomy`, `ProductVersion`, `1.0.0` ve `_Tables` gelir. Nereden kesileceğini `!_StringPool` söyler: 4 byte'lık kod sayfası, `0x04E4` (1252), ardından her dizge için 2 byte uzunluk ve 2 byte başvuru sayısı; toplam 7 dizge. Dizge kimlikleri 1'den başlar. `!Property` tablosunu 2 byte'lık dizge kimlikleri olarak sütun sütun saklar:

```
00000c00: 0300 0500 0400 0600                      ........
```

Birinci sütun 3 ve 5, ikinci sütun 4 ve 6 kimliklerini okur. Sonuç iki satırdır: `ProductName = File Anatomy` ve `ProductVersion = 1.0.0`. `!_Tables` ise 1 kimliğini, yani `Property` adını tutar.

## Sık sorulan sorular

### DMG dosyasının başında neden sihirli sayı yok?

UDIF başlığını sondaki 512 byte'lık `koly` kapanışında tutar. Veri çatalı genellikle 0. ofsette başladığından ilk byte'lar sıkıştırılmış disk verisidir. Bu yüzden dosya sonundan 512 byte önce `koly` aranır.

### UDZO, UDBZ ve ULFO arasındaki fark nedir?

Yalnızca parça sıkıştırması farklıdır: zlib (`0x80000005`), bzip2 (`0x80000006`) ve LZFSE (`0x80000007`). Kapanış ve XML düzeni aynıdır.

### MSI dosyası eski bir .doc dosyasıyla aynı biçimde mi?

İkisi de `D0 CF 11 E0 A1 B1 1A E1` ile başlayan Compound File Binary dosyalarıdır. MSI veritabanı tablolarını akışlar olarak tutar ve kökü Windows Installer CLSID'sini taşır. `.doc` ise bunun yerine bir Word belgesi tutar.

### MSI akış adları onaltılık düzenleyicide neden anlamsız görünür?

Tablo adları, bir `0x4840` işaretinden sonra `0x3800`–`0x47FF` aralığında UTF-16 birimi başına iki karakter olarak paketlenir. Düz bir UTF-16 görünümü bunları seyrek CJK karakterleri olarak gösterir. 6 bitlik çiftler çözülünce `!Property` gibi adlar çıkar.
