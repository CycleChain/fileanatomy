---
title: FLV dosyasının içi: bir başlık ve etiket zinciri
description: Küçük bir Flash Video dosyasını elle okuyoruz: 9 byte’lık başlık, onMetaData, H.264 ve AAC kurulum etiketleri, kareler ve Enhanced RTMP’nin codec’leri.
date: 2026-12-29
tags: flv, flash video, rtmp, h.264, aac
formats: flv, mp4
---

Flash Player artık yok, ama video biçimi duruyor. Birçok canlı yayının gönderildiği RTMP protokolü, [FLV dosyasıyla](/tr/flv/) aynı ses ve video gövdelerini taşır; kayıt programları bu yüzden onu hâlâ yazar. Biçim, en yalın video kaplarından biridir: kısa bir başlık, ardından peş peşe etiketler.

Örnek bu site için hazırlandı. 3.174 byte uzunluğundadır: 64×48 boyutunda bir test deseninin H.264 ile 0,6 saniyesi ve AAC ile 440 Hz’lik bir ton. Başlangıcı şöyle:

```
00000000: 464c 5601 0500 0000 0900 0000 0012 0001  FLV.............
00000010: 0c00 0000 0000 0000 0200 0a6f 6e4d 6574  ...........onMet
00000020: 6144 6174 6108 0000 000c 0008 6475 7261  aData.......dura
00000030: 7469 6f6e 003f e666 6666 6666 6600 0577  tion.?.ffffff..w
```

## Başlık: 9 byte

[`46 4C 56`](/tr/magic/46-4c-56-01/) “FLV”, `01` ise sürümdür. Sonraki byte iki [bayrak](/tr/glossary/flags/) taşır: 2. bit ses etiketleri, 0. bit video etiketleri olduğunu söyler. `05` ikisini de taşır. `00 00 00 09` başlığın uzunluğudur. Biçimdeki bütün sayılar big-endian’dır.

Ardından dört sıfır byte gelir. Her etiketin arkasında kendi boyutu durur, böylece oynatıcı geriye doğru da ilerleyebilir. İlk etiketten önce atlanacak bir şey olmadığından boyut 0’dır.

## Etiket: 11 byte ve verisi

İlk etiket 0x0D’de başlar:

- `12` türdür. 8 ses, 9 video, 18 yani hex 12 ise betik verisidir.
- `00 01 0C` verinin boyutudur: 24 bitlik bir sayı olarak 268 byte.
- `00 00 00` milisaniye olarak zaman, ardındaki `00` ise onun en yüksek byte’ıdır. Biçim zamana önce 24 bit ayırmıştı; bu 4 saat 39 dakikaya yeter. Dördüncü byte arkaya eklendi; bu yüzden değeri en büyük olduğu hâlde en sonda durur.
- `00 00 00` akış numarasıdır, dosyada her zaman 0’dır.

Sonra veri, onun ardından da etiketin tamamının boyutu gelir. Burada `00 00 01 17`, yani 279’dur: 11 + 268.

Dizin yoktur. Oynatıcı bir ana atlamak için etiketleri tek tek geçmek ya da yeri tahmin etmek zorundadır. Bazı araçlar bu yüzden ilk etikete bir anahtar kare listesi ekler.

## onMetaData

Betik verisi AMF0 ile yazılır; Flash’tan gelen bu biçimde her değerin önünde bir tür byte’ı vardır. `02` dizedir: uzunluk `00 0A`, metin `onMetaData`. `08` adlı öğeleri olan bir dizidir, burada yaklaşık 12 öğelik: `00 00 00 0C`. Her öğe, tür byte’ı olmayan bir ad ile tür byte’ı olan bir değerdir:

- `00 08` ve `duration`, ardından sayı türü `00`: `3F E6 66 66 66 66 66 66`, 64 bitlik kayan noktalı sayı olarak 0,7’dir.
- `width` ve `height` 64 ve 48’dir, onlar da kayan noktalıdır.
- `videocodecid` 7, `audiocodecid` 10’dur. Video ve ses etiketlerinin başlıklarında duran sayılar da bunlardır.

Boş bir ad ve `09` listeyi bitirir. Bu değerler kolaylık içindir: oynatıcı daha tek kare okumadan süreyi gösterebilir. Kareler onlara bağlı değildir.

## İlk video etiketinde görüntü yok

```
00000120: 0000 0009 0000 0117 0900 0034 0000 0000  ...........4....
00000130: 0000 0017 0000 0000 0164 000a ffe1 0019  .........d......
00000140: 6764 000a ac58 4447 b011 0000 0300 0100  gd...XDG........
```

0x128’deki etiket videodur: tür `09`, 52 byte veri. İlk byte `17`, tek byte’ta iki sayıdır: kare türü 1, yani anahtar kare; codec 7, yani H.264. Sonraki byte paketin türünü söyler. `00` dizi başlığı, `01` kare, `02` ise dizinin sonudur. Ardından 3 byte’lık gösterim farkı gelir, burada 0’dır.

0x138’den sonrası çözücünün yapılandırmasıdır. `01` sürümü, `64 00 0A` ise profil 100 (High), seviye 1.0 demektir. `E1` ve `00 19` uzunluğundan sonra, görüntü boyutunu veren 25 byte’lık dizi parametreleri durur. Bir [MP4 dosyası](/tr/mp4/) aynı kaydı `avcC` kutusunda taşır. Bir araç H.264’ü bu sayede yeniden kodlamadan bir kaptan ötekine geçirebilir.

## İlk ses etiketinde ses yok

```
00000160: 12c8 b0fd f8f8 0000 0000 3f08 0000 0700  ..........?.....
00000170: 0000 0000 0000 af00 1208 56e5 0000 0000  ..........V.....
```

0x16B’deki etiket sestir: tür `08`, 7 byte veri. `AF` tek byte’ta dört alandır: AAC için biçim 10, ardından 44 kHz, 16 bit, stereo. Oysa bu örneğin sesi monodur. Belirtim bu bitleri AAC için sabitler ve oynatıcılara onları dikkate almamalarını söyler.

Gerçek değerler, `00` paket türünden sonraki iki byte’tadır: `12 08`. Bit olarak okununca 00010 0100 0001 000 çıkar: nesne türü 2 (AAC LC), hız numarası 4 (44.100 Hz) ve 1 kanal.

## Kareler

```
00000180: 1209 0001 3c00 0000 0000 0000 1701 0000  ....<...........
00000190: 6400 0001 3365 8882 008f d23a 0bf3 efa5  d...3e.....:....
```

0x181’deki etiket ilk görüntüdür: 0 anında 316 byte. `17 01` anahtar kare, H.264 ve bu kez gerçekten bir kare demektir. `00 00 64` gösterim farkıdır, 100 ms: görüntü 0’da çözülür, 100’de gösterilir. H.264 kareleri gösterildiklerinden başka bir sırayla saklayabilir; bu sayı onları yerine koyar.

`00 00 01 33` ardından gelen birimin uzunluğudur, 307 byte; `65` onun bir anahtar kare dilimi olduğunu belirtir. Öteki video kareleri `27` ile başlar: kare türü 2, yani kendinden önceki karelere gerek duyar. Ardından çoğu zaman art arda gelen ses etiketleri ve aralarında tek tek video etiketleri sürer. Son etiket, yani 37., `17 02` ile başlar: görüntü taşımaz, çözücüye H.264 dizisinin bittiğini söyler. FLV’nin kendi bitiş işareti yoktur ve oynatıcı buna gerek duymaz. Yarıda kesilen bir kayıt bu yüzden son tam etiketine kadar oynatılabilir.

## Yeni codec’ler: Enhanced RTMP

Codec numarasının yalnızca dört biti vardır; H.265, VP9 ve AV1 de Adobe’den hiç numara almadı. Veovera grubunun yayımladığı Enhanced RTMP bunun yerine ilk byte’ın en üst bitini kullanır. [FLV sayfasındaki](/tr/flv/) “VP9 (Enhanced RTMP)” ön ayarı bunu gösterir:

```
000000b0: 0000 0000 0000 0900 0000 aa09 0000 1100  ................
000000c0: 0000 0000 0000 9076 7030 3901 0000 0001  .......vp09.....
```

0xC6’daki `90` bit olarak 1001 0000’dır: yeni düzen, kare türü 1, paket türü 0. Codec ardından [FourCC](/tr/glossary/fourcc/) olarak gelir: `76 70 30 39`, “vp09”. Ses de aynısını ses biçimi 9 ve “Opus” gibi adlarla yapar. Yalnızca eski listeyi bilen bir oynatıcı burada codec 0 okur ve vazgeçer.

## Sık sorulan sorular

### FLV dosyasını kalite kaybı olmadan MP4’e çevirebilir miyim?

İçinde H.264 ve AAC varsa evet: `ffmpeg -i in.flv -c copy out.mp4` kareleri olduğu gibi kopyalar. Eski dosyalarda Sorenson H.263 ya da VP6 video bulunur; onların yeniden kodlanması gerekir.

### FLV dosyam neden süre göstermiyor ya da yanlış gösteriyor?

Süre yalnızca onMetaData içindeki bir değerdir. Yayın yapan ya da kaydeden program bu etiketi en başta, süreyi henüz bilemezken yazar ve her program geri dönüp onu doldurmaz. Dosyayı `ffmpeg -c copy` ile yenisine kopyalamak süreyi yeniden yazar.

### F4V dosyası bir FLV dosyası mı?

Hayır. F4V, kendi uzantısı olan bir MP4’tür. FLV dosyasının bayraklarının durduğu 4 ofsetinde onda `ftyp` vardır.

### FLV dosyasında virüs olabilir mi?

Dosya çözücüler için veri taşır, program kodu taşımaz. Bozuk ya da özel hazırlanmış bir dosya ancak oynatıcıdaki bir hata yoluyla zarar verebilir; önemli olan oynatıcının güncel olmasıdır. [SWF dosyası](/tr/blog/inside-a-swf-file/) farklıdır: o gerçekten kod içerir.
