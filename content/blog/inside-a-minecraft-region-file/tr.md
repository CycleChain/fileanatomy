---
title: Minecraft bölge dosyası: .mca chunk'ları nasıl saklar
description: Bir .mca dosyası 4 KiB'lık iki tablo ve 4.096 byte'lık sektörlerde en çok 1.024 sıkıştırılmış chunk'tır. Küçük bir örneği tablodan NBT'ye izliyoruz.
date: 2026-12-22
tags: minecraft, mca, anvil, bölge dosyası, nbt, zlib, chunk
formats: mca, nbt
---

Minecraft Java sürümü dünyasını chunk'lara, yani 16 × 16 blokluk sütunlara böler. Bir [bölge dosyası](/tr/mca/) bunlardan en çok 1.024 tanesini, 32 × 32 chunk'lık bir kareyi tutar. Başlığı ve [sihirli sayısı](/tr/glossary/magic-number/) yoktur. Doğrudan bir konum tablosuyla başlar.

Örnek bu site için yazıldı. İki chunk'ı ve 20.480 byte'ı vardır; bu, 4.096 byte'lık beş [sektör](/tr/glossary/sector/) eder:

| Sektör | Ofset | İçerik |
|---|---|---|
| 0 | 0x0000 | konum tablosu |
| 1 | 0x1000 | zaman damgası tablosu |
| 2 | 0x2000 | chunk 1, 0 |
| 3 | 0x3000 | boş |
| 4 | 0x4000 | chunk 3, 2 |

## Chunk'tan dosyasına

Oyun x = 33, z = -32 chunk'ını arıyor. İkisini de 32'ye böler ve aşağı yuvarlar: 1 ve -1. Dosya `r.1.-1.mca` olur. Kalanlar 1 ve 0'dır; demek ki chunk dosyanın içinde 1 + 32 × 0 = 1 numaradır.

Aşağı yuvarlamak eksi sayılarda önemlidir. Chunk -1, 0 numaralı değil -1 numaralı bölgededir ve oradaki yeri 31'dir.

## Konum tablosu

1.024 girdinin her biri dört byte'tır; bu yüzden 1 numaralı girdi 4 ofsetindedir:

```
00000000: 0000 0000 0000 0201 0000 0000 0000 0000  ................
```

İlk üç byte, `00 00 02`, chunk'ın başladığı sektörü [big-endian](/tr/glossary/endianness/) bir sayı olarak verir. 2 × 4.096 = 8.192, yani 0x2000. Dördüncü byte, `01`, chunk için ayrılan sektör sayısıdır.

0 numaralı girdi tamamen sıfırdır: chunk 0, 0 dosyada yoktur. Dünya onu hiç üretmemiştir ya da bir araç silmiştir.

İkinci chunk x = 3, z = 2'dedir. Sırası 3 + 32 × 2 = 67, yeri 67 × 4 = 0x10C'dir:

```
00000100: 0000 0000 0000 0000 0000 0000 0000 0401  ................
```

`00 00 04 01`, sektör 4 ve bir sektör uzunluk demektir.

Sayı tek byte'tır; bu yüzden bir chunk en çok 255 sektör, yani 1.020 KiB kaplayabilir. Bu [ofset tablosu](/tr/glossary/offset-table/) da dikkatle okunmalıdır. Bir girdi dosyanın sonunun ötesini gösterebilir ya da iki girdi aynı sektörü isteyebilir. [Bölge dosyası sayfasındaki](/tr/mca/) hasarlı hazır örnekte, altı sektörlük dosyada 99 numaralı sektörü gösteren bir girdi vardır.

## Zaman damgaları

İkinci sektör aynı sırayı ve aynı dört byte'lık girdileri kullanır. Bir chunk'ın zamanı her zaman konumundan 4.096 byte sonradır:

```
00001000: 0000 0000 6955 b900 0000 0000 0000 0000  ....iU..........
```

`69 55 B9 00`, 1.767.225.600'dür; saniye cinsinden bir [Unix zaman damgası](/tr/glossary/unix-timestamp/): 2026-01-01 00:00:00 UTC. Chunk'ın son yazıldığı anı söyler. Chunk 3, 2'nin 0x110C'deki girdisi `69 55 C7 10`, yani bir saat sonrasıdır.

## Chunk: uzunluk, sıkıştırma, veri

Chunk'ın kendisi 0x2000'de başlar:

```
00002000: 0000 00b3 0278 da35 8d51 0ec1 6010 84a7  .....x.5.Q..`...
```

| Ofset | Byte'lar | Anlamı |
|---|---|---|
| 0x2000 | `00 00 00 B3` | uzunluk: 179 byte |
| 0x2004 | `02` | sıkıştırma: zlib |
| 0x2005 | `78 DA` | zlib başlığı |
| 0x2007 | `35 8D 51 …` | 172 byte DEFLATE verisi |
| 0x20B3 | `3D 19 42 95` | Adler-32 sağlaması |

Uzunluk sıkıştırma byte'ını da sayar; yani ardından 178 byte veri gelir. Bu byte'ın değerleri şunlardır:

- 1 gzip'tir; pratikte kullanılmaz.
- 2 [zlib](/tr/glossary/zlib/), yani varsayılandır.
- 3 sıkıştırılmamış demektir.
- 4, 24w04a ön sürümünde eklenen LZ4'tür. Sunucu bunu `server.properties` içinde seçebilir.
- 127 özel bir algoritmadır. Adı veriden önce gelir.

Veri, sıkıştırılmamış byte'ların [Adler-32](/tr/glossary/adler-32/) sağlamasıyla biter. Chunk'ı açan bir okuyucu bunu denetleyebilir. Bölge dosyasında başka sağlama yoktur: tabloları korumasızdır.

```
000020b0: e5b2 0f3d 1942 9500 0000 0000 0000 0000  ...=.B..........
```

Chunk 0x20B7'de biter. Sektörün kalan 3.913 byte'ı [dolgudur](/tr/glossary/padding/).

## İçinden çıkan: NBT

178 byte açılınca 221 byte [NBT](/tr/nbt/) verir. NBT, Minecraft'ın kayıtlı verisi için kullandığı adlı etiketler ağacıdır. Şöyle başlar:

- `0A 00 00`, adı boş olan kök compound'u açar.
- `03 00 0B`, `DataVersion`, `00 00 0F 73` bir tamsayıdır: 3.955, veri düzeninin sürümü.
- `03 00 04`, `xPos`, `00 00 00 21` 33'tür.
- `03 00 04`, `zPos`, `FF FF FF E0` -32'dir.

Bir chunk'ın bütün etiketlerini görmek için [bölge dosyası sayfasını](/tr/mca/) açın, İçerik sekmesine geçin ve chunk'ın yanındaki Aç düğmesine basın. Chunk, NBT dosyası olarak açılır.

Bu iki konum tabloyu doğrular. 33 mod 32, 1'dir; -32 mod 32 ise 0'dır: chunk'ı bulduğumuz yer.

Bloklar `sections` listesindedir. Her kesit 16 × 16 × 16 blokluk bir küptür. İçinde blok adlarından oluşan bir palet vardır; 64 bitlik sayılardan oluşan bir dizi de her bloğun paletteki sırasını tutar. [NBT, PUD ve Heroes BMP yazısı](/tr/blog/minecraft-nbt-warcraft-pud-and-heroes-bmp/) bir NBT dosyasını etiket etiket okur.

## Boş sektör

3 numaralı sektörü hiçbir girdi göstermez. Bir chunk büyüyünce bölge dosyasında böyle boşluklar oluşur: chunk eski yerine sığmaz, oyun onu başka yere yazar ve eski sektörler boşa çıkar. Oraya sığan bir sonraki chunk bu yeri kullanabilir.

Boş bir sektörün byte'ları her zaman sıfır değildir. Hasarlı hazır örnekte 3 numaralı sektör, hiçbir girdi göstermese de eski bir chunk'ı eksiksiz taşır. Bir kurtarma aracı böyle chunk'ları arayabilir: bir sektörün başında sığan bir uzunluk, bilinen bir sıkıştırma byte'ı ve geçerli bir zlib başlığı.

## Çok büyük chunk'lar

1.020 KiB'ı aşan bir chunk tek byte'lık sayıya sığmaz. Oyun verisini ayrı bir dosyaya yazar; ilk chunk'ımız için bu `c.33.-32.mcc` olurdu. Bölge dosyasında 1 uzunluğu ve 128 eklenmiş sıkıştırma byte'ı kalır. `0x82`, yani 130, bir `.mcc` dosyasındaki zlib verisi demektir. Yalnızca `.mca` dosyalarını kopyalayan bir yedek bu chunk'ları kaybeder.

## .mcr ve .mca

Bu düzen Anvil'den eskidir. Beta 1.3 ile McRegion, yani `.mcr` olarak geldi. Java sürümü 1.2.1'de Anvil, chunk'ların içindeki NBT'yi ve uzantıyı değiştirdi; tabloları ve sektörleri değiştirmedi. Aynı kod ikisini de okur.

Bedrock sürümü bölge dosyası kullanmaz. Chunk'ları bir LevelDB veritabanında saklar ve NBT'si little-endian'dır.

## Sık sorulan sorular

### Dünyanın bir bölümünü sıfırlamak için bölge dosyasını silebilir miyim?

Oyun bulamadığı chunk'ları yeniden üretir; bu yüzden silinen dosyanın alanı, yani 512 × 512 blok, bir oyuncu oraya döndüğünde yeni olur. Orada yapılmış her şey kaybolur. Önce dünyayı kapatın ve bir kopyasını alın.

### .mca dosyam neden içindeki chunk'lardan büyük?

Her chunk 4.096 byte'lık tam sektörler kaplar ve boşa çıkan sektörler dosyada kalır. Örnekteki iki chunk uzunluk alanlarıyla birlikte 362 byte'tır, dosya ise 20.480 byte.

### Dosya boyutu 4.096'nın katı değilse bu ne demektir?

Son chunk normalde tam bir sektöre tamamlanır. Boyut 4.096'nın katı değilse dosyanın sonu eksiktir ya da dosya tam yazılmamıştır.

### Dosyanın başında neden imza yok?

Format, hangi dosyaları açtığını bilen tek bir program için yapıldı. Başka programlar tabloları denetlemek zorundadır. İlk dört byte chunk 0, 0'ın konumudur ve o chunk yoksa sıfırdır.
