---
title: AIFF, CAF ve RF64: WAV'ın akrabaları, byte byte
description: AIFF big-endian'dır, CAF'ın boyutları 64 bittir, RF64 WAV'ı 4 GiB'ın ötesine taşır. Üç küçük örnek dosyanın byte'larını okuyup WAV ile karşılaştırıyoruz.
date: 2026-12-22
tags: aiff, caf, rf64, bw64, wav, ses, byte sırası
formats: aiff, caf, rf64
---

[WAV](/tr/wav/) dosyasının iki sabit özelliği vardır. Sayıları [little-endian](/tr/glossary/endianness/) saklanır ve boyutları 32 bittir; bu yüzden 4 GiB'ta biter. 48 kHz, stereo, 24 bit bir kayıtta bu yaklaşık 4 saat 8 dakika eder. AIFF, CAF ve RF64 bu iki konuya kendi yanıtını verir:

| Format | Başlangıcı | Başlık sayıları | PCM örnekleri | Blok boyutu |
|---|---|---|---|---|
| WAV | `RIFF` | little-endian | little-endian | 32 bit |
| [AIFF](/tr/aiff/) | `FORM` | big-endian | big-endian, `sowt` ile little-endian | 32 bit |
| [CAF](/tr/caf/) | `caff` | big-endian | ikisi de olur, bir bayrak söyler | 64 bit |
| [RF64 / BW64](/tr/rf64/) | `RF64` ya da `BW64` | little-endian | little-endian | 32 bit, 64 bit değerler `ds64` içinde |

Dördü de bir [blok](/tr/glossary/chunk/) zinciridir: dört harfli bir kimlik, bir boyut ve veri. Aşağıdaki üç örnek bu site için üretildi. Her biri 50 ms'lik 440 Hz bir ton taşır: 8.000 Hz, mono, 16 bit, 400 çerçeve, 800 byte ses.

## AIFF: big-endian ve 80 bitlik örnekleme hızı

AIFF örneği 988 byte'tır ve şöyle açılır:

```
00000000: 464f 524d 0000 03d4 4149 4646 434f 4d4d  FORM....AIFFCOMM
00000010: 0000 0012 0001 0000 0190 0010 400b fa00  ............@...
00000020: 0000 0000 0000 4e41 4d45 0000 0011 4669  ......NAME....Fi
```

[`46 4F 52 4D`](/tr/magic/46-4f-52-4d/), `FORM` demektir. `00 00 03 D4` boyutu 980'dir: dosya boyutu eksi 8. Aynı sayı WAV'da `D4 03 00 00` diye saklanırdı. 8. ofsetteki form türü `AIFF`'tir.

0x0C'deki `COMM` bloğunun 18 byte verisi vardır. `00 01` bir kanal, `00 00 01 90` 400 çerçeve, `00 10` ise 16 bit demektir. Sonraki on byte, `40 0B FA 00 00 00 00 00 00 00`, 80 bitlik kayan noktalı sayı olarak örnekleme hızıdır:

- İlk iki byte işareti ve üssü tutar: 0x400B = 16.395. Bundan 16.383 çıkarılınca 12 kalır.
- Öteki sekiz byte mantistir: `FA 00 …`, 1,953125 eder.
- 1,953125 × 2^12 = 8.000 Hz.

Ardından 17 byte'lık `NAME` bloğu gelir: `File Anatomy tone`. Uzunluk tek sayı olduğu için 0x3F'de sıfır değerli bir [dolgu byte'ı](/tr/glossary/padding/) durur ve sonraki blok 0x40'ta başlar. İşaretlerden, bir enstrüman bloğundan ve bir yorumdan sonra en sonda ses gelir:

```
000000a0: 3020 487a 2c20 3530 206d 732e 5353 4e44  0 Hz, 50 ms.SSND
000000b0: 0000 0328 0000 0000 0000 0000 0000 15ae  ...(............
```

`SSND` bloğunda 808 byte veri vardır: bir ofset, bir blok boyutu (burada ikisi de sıfır) ve 0xBC'den başlayan 800 byte'lık örnekler. İkinci örnek `15 AE`, yani 5.550'dir.

**Byte sırası.** Düz AIFF her zaman big-endian'dır. Form türü `AIFC` olan AIFF-C, `COMM` bloğuna bir sıkıştırma türü ekler. `sowt` türü hiçbir şeyi sıkıştırmaz: "twos" sözcüğünün tersten yazılışıdır ve örneklerin little-endian olduğunu söyler. Başlıklar big-endian kalır.

**4 GiB.** AIFF'in buna bir yanıtı yoktur. Blok boyutu 32 bittir; üstelik AIFF 1.3 belirtimi onu işaretli sayı olarak tanımlar ve işaretli değer 2.147.483.647 byte'ta biter. 2 GiB'ı aşan bir dosyanın açılıp açılmayacağı programa bağlıdır.

## CAF: baştan beri 64 bitlik boyutlar

CAF örneği aynı ses örneklerini 953 byte'ta taşır:

```
00000000: 6361 6666 0001 0000 6465 7363 0000 0000  caff....desc....
00000010: 0000 0020 40bf 4000 0000 0000 6c70 636d  ... @.@.....lpcm
00000020: 0000 0000 0000 0002 0000 0001 0000 0001  ................
00000030: 0000 0010 6368 616e 0000 0000 0000 000c  ....chan........
```

Başlık sekiz byte'tır: [`63 61 66 66`](/tr/magic/63-61-66-66/) (`caff`), sürüm 1 ve boş 16 bayrak biti. İçinde dosya boyutu yoktur; dosya büyüdüğünde burada güncellenecek bir şey de olmaz.

İlk blok `desc` olmalıdır. Boyutu sekiz byte tutar: `00 00 00 00 00 00 00 20`, yani 32. 0x14'teki örnekleme hızı sıradan bir 64 bit kayan noktalı sayıdır: `40 BF 40 00 00 00 00 00`, 8.000 demektir. Ardından `lpcm` biçim kimliği, bayraklar, paket başına 2 byte, paket başına 1 çerçeve, 1 kanal ve 16 bit gelir.

Ses, 0x89'daki `data` bloğundadır:

```
00000080: 2048 7a20 7369 6e65 0064 6174 6100 0000   Hz sine.data...
00000090: 0000 0003 2400 0000 0000 0015 ae28 cb37  ....$........(.7
```

`00 00 00 00 00 00 03 24` boyutu 804'tür: 4 byte'lık bir düzenleme sayacı ve 800 byte ses. Blok tek sayılı bir ofsette başlar, çünkü CAF'ta dolgu byte'ı yoktur. Örnekler 0x99'da, AIFF dosyasındaki gibi `00 00 15 AE` ile başlar.

**Byte sırası.** Başlıklar her zaman big-endian'dır. PCM'de örneklerin sırasını biçim bayraklarının 1. biti verir. Burada 0x20'deki bayraklar `00 00 00 00` olduğu için örnekler big-endian'dır.

**4 GiB.** İşaretli 64 bitlik boyut sınırı kaldırır. `data` son bloksa boyutu -1, yani sekiz `FF` byte'ı da olabilir: o zaman ses dosyanın sonuna kadar sürer. Başlığı son kez güncellenmeden duran bir kayıt da böylece okunabilir.

CAF sıkıştırılmış ses de taşıyabilir. Paketlerin boyutu değişiyorsa bir `pakt` bloğu bu boyutları [değişken uzunluklu tamsayılar](/tr/glossary/varint/) olarak listeler. [CAF sayfasındaki](/tr/caf/) AAC ön ayarında `81 2B`, 171 byte'lık bir pakettir: 1 × 128 + 43.

## RF64: ikinci bir boyut takımı taşıyan WAV

RF64, WAV'da olabildiğince az şey değiştirir. Örnek 1.534 byte'tır:

```
00000000: 5246 3634 ffff ffff 5741 5645 6473 3634  RF64....WAVEds64
00000010: 1c00 0000 f605 0000 0000 0000 2003 0000  ............ ...
00000020: 0000 0000 9001 0000 0000 0000 0000 0000  ................
```

[`52 46 36 34`](/tr/magic/52-46-36-34/), `RIFF`'in yerinde durur. 32 bitlik boyut `FF FF FF FF`'tir ve "`ds64`'e bak" anlamına gelir. Bu blok ilk sırada olmalıdır; 28 byte'ı dört little-endian sayı tutar:

| Ofset | Byte'lar | Değer |
|---|---|---|
| 0x14 | `F6 05 00 00 00 00 00 00` | 1.526, dosya boyutu eksi 8 |
| 0x1C | `20 03 00 00 00 00 00 00` | 800, sesin boyutu |
| 0x24 | `90 01 00 00 00 00 00 00` | 400, örnek sayısı |
| 0x2C | `00 00 00 00` | öteki büyük blokların tablosunda 0 girdi |

Ardından yayıncılık bilgilerini taşıyan bir `bext` bloğu, sonra sıradan bir `fmt ` ve ses gelir:

```
000002c0: 7420 1000 0000 0100 0100 401f 0000 803e  t ........@....>
000002d0: 0000 0200 1000 6461 7461 ffff ffff 0000  ......data......
```

Örnekleme hızı `40 1F 00 00`, yani little-endian tamsayı olarak 8.000'dir. 0x2DA'daki `data` boyutu yine `FF FF FF FF`'tir; okuyucu 800 değerini `ds64`'ten alır.

**Byte sırası.** WAV'dakiyle aynıdır.

**4 GiB.** Bu tasarım kaydedicinin geç karar vermesine izin verir. Kayıt, başında en az 28 byte'lık bir `JUNK` bloğu bulunan normal bir `RIFF` dosyası olarak başlar. 4 GiB aşılırsa program 64 bitlik boyutları `JUNK`'ın üzerine yazar, adını `ds64` yapar ve `RIFF`'i `RF64` ile değiştirir. Ses yerinden oynamaz. [WAV sayfasındaki](/tr/wav/) Broadcast WAV ön ayarında 0x0C'de böyle bir `JUNK` bloğu var.

[`42 57 36 34`](/tr/magic/#42-57-36-34) (`BW64`), ITU-R BS.2088'deki sürümdür. Aynı `ds64` fikrini kullanır; her izde ne olduğunu anlatan `chna` ve `axml` bloklarını tanımlar.

## Sık sorulan sorular

### Bu formatlardan hangileri 4 GiB'tan büyük olabilir?

CAF ve RF64 / BW64. WAV ile AIFF'in boyutları 32 bittir. Bu sitede 512 MB'a kadar dosya açabilirsiniz, çünkü tarayıcı dosyanın tamamını okur.

### AIFF, WAV'dan daha mı iyi ses verir?

Hayır. Örnekleme hızı, örnek boyutu ve kanal sayısı aynıysa ikisi de aynı PCM değerlerini taşır. Yalnızca byte sırası ve başlıklar farklıdır.

### WAV dosyam neden RF64 ile başlıyor?

Dosyayı yazan program 64 bitlik türevi kullanmış; bunun nedeni genellikle kaydın 4 GiB'a sığmamasıdır. Bazı programlar onu her boyutta yazabilir. Uzantı çoğu zaman `.wav` kalır.

### AIFF ya da CAF dosyasının adını .wav yapabilir miyim?

Yapabilirsiniz, ama byte'lar aynı kalır. Dosya yine `FORM` ya da `caff` ile başlar ve başlıklar yine big-endian'dır. Bir dönüştürücünün yeni başlıklar yazması, sıra farklıysa her örneğin byte'larını da çevirmesi gerekir.
