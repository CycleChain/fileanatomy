---
title: Chunk, kutu ve atom: kapsayıcı formatlar nasıl çalışır
description: PNG ve RIFF blokları, MP4 kutuları, Matroska öğeleri, Ogg sayfaları, FLAC ve GLB blokları: tek bir tür-uzunluk-değer fikri, dokuz byte düzeninde.
date: 2026-12-11
updated: 2026-12-22
tags: kapsayıcı formatlar, chunk, kutu, atom, riff, ebml, mp4
formats: png, wav, rf64, aiff, caf, webp, avi, mp4, mov, avif, heic, mkv, webm, ogg, flac, gltf
---

Kapsayıcı format, ses ve video akışları, görüntüler ya da meta veri gibi başka verileri, her biri bir tür ve bir uzunlukla başlayan, kendini tanımlayan bloklar içinde tutan bir dosya formatıdır. Medya ve binary formatların çoğu bu şekilde çalışır. Okuyucu türe bakar, onunla ilgilenip ilgilenmediğine karar verir ve uzunluğu kullanarak bir sonraki bloğa atlar. PNG bu bloklara chunk der, RIFF (WAV, WebP, AVI) de chunk der, MP4 kutu (box) der, QuickTime atom derdi, Matroska öğe (element) der, Ogg veriyi sayfalara, FLAC ise meta veri bloklarına böler. Fikir aynıdır; byte düzenleri birkaç kararda ayrılır: önce hangisi gelir, uzunluk ne kadar geniştir, uzunluk başlığı da sayar mı, hangi [byte sırası](/tr/glossary/endianness/) kullanılır ve bir sağlama var mı. Bu yazı her düzeni bu sitedeki örnek dosyalardan okuyor.

## Kapsayıcı ve kodek farkı

Kapsayıcı, verinin dosyada nerede duracağına karar verir; kodek ise o verinin nasıl kodlanacağına. [MP4 örneği](/tr/mp4/), `avc1` kaydıyla tanımlanan H.264 video taşıyan bir ISO BMFF kapsayıcısıdır. Aynı H.264 akışı yeniden kodlanmadan bir Matroska (`.mkv`) dosyasına taşınabilir; remux denen işlem budur. Bir WAV dosyası genellikle sıkıştırılmamış PCM taşıyan bir RIFF kapsayıcısıdır; WebP ise bir VP8 ya da VP8L bit akışını saran bir RIFF kapsayıcısıdır. Dosya uzantısı kodeği değil kapsayıcıyı adlandırır; bu yüzden bir oynatıcı bir dosyayı açıp yine de oynatamayabilir.

## Desen: tür, uzunluk, değer

Tür-uzunluk-değer (TLV), büyümesi gereken formatlar için bilinen en eski numaradır. Bilinmeyen bir türle karşılaşan okuyucunun onu anlaması gerekmez: uzunluk ne kadar atlayacağını söyler. Eski bir PNG çözücünün, hiç duymadığı yardımcı (ancillary) blokları taşıyan bugünkü bir PNG'yi açabilmesinin ve bir MP4 oynatıcının daha yeni bir kodlayıcının eklediği kutuları görmezden gelebilmesinin sebebi budur.

Türevleri üç soru ayırır:

1. **Sıra.** Önce uzunluk mu (PNG, MP4, GLB), önce tür mü (RIFF, Matroska)?
2. **Genişlik.** Sabit 32 bitlik bir uzunluk mu (PNG, RIFF, GLB), 64 bit mi (CAF), 64 bitlik kaçışı olan 32 bit mi (MP4), 24 bit mi (FLAC), yoksa değişken uzunluklu bir tamsayı mı (Matroska)?
3. **Uzunluğun saydığı.** Yalnızca yük mü (PNG, RIFF, FLAC, GLB), başlık dahil bütün blok mu (MP4)?

## PNG blokları: uzunluk, tür, veri, CRC

Sekiz byte'lık imzadan sonra bir PNG dosyası bir blok listesidir. Her blok 4 byte'lık big-endian bir uzunluk, 4 byte'lık bir tür, veri ve tür ile veri üzerinden hesaplanan 4 byte'lık bir CRC-32'den oluşur. Uzunluk yalnızca veriyi sayar.

```
00000000: 8950 4e47 0d0a 1a0a 0000 000d 4948 4452  .PNG........IHDR
00000010: 0000 0004 0000 0004 0802 0000 0026 9309  .............&..
00000020: 2900 0000 1b74 4558 7443 6f6d 6d65 6e74  )....tEXtComment
```

8. ofsette `00 00 00 0D` verinin 13 byte olduğunu söyler, `49 48 44 52` `IHDR` türüdür. 13 byte genişlik 4, yükseklik 4, bit derinliği 8 ve renk türü 2'yi (RGB) verir; 0x1D'deki `26 93 09 29` ise [CRC-32](/tr/glossary/crc-32/) değeridir. Sonraki blok 0x21'de başlar: 27 byte'lık `tEXt`. Ardından 0x48'de 41 byte sıkıştırılmış piksel taşıyan `IDAT` ve 0x7D'de hiç verisi olmayan `IEND` gelir: yalnızca sıfır uzunluk, tür ve sabit CRC `AE 42 60 82`.

### Tür adı bir bayrak kümesidir

PNG blok türleri dört ASCII harfidir ve her harfin büyük ya da küçük olması bir bayraktır (byte'ın 5. biti):

- **Birinci harf:** büyük harf kritik, küçük harf yardımcı demektir. Bilinmeyen kritik bir blokla karşılaşan çözücü durmalıdır. Bilinmeyen yardımcı bir blok atlanabilir.
- **İkinci harf:** büyük harf kayıtlı, genel bir tür; küçük harf özel bir türdür.
- **Üçüncü harf:** ayrılmıştır, her zaman büyük harftir.
- **Dördüncü harf:** küçük harf "kopyalanması güvenli" demektir. Görüntü verisini değiştiren bir düzenleyici bloğu olduğu gibi koruyabilir.

Yani `tEXt` yardımcı, genel ve kopyalanması güvenli bir bloktur; `IHDR` ise kritiktir. Bir format, başkalarının onu bir kayıt defterine bakmadan genişletmesine böyle izin verir.

## RIFF blokları: önce tür, little-endian, çift sayıya dolgu

RIFF; WAV, AVI ve WebP'nin altındaki kapsayıcıdır. Bir blok dört karakterlik bir kod, 4 byte'lık little-endian bir boyut ve veriden oluşur. Boyut yalnızca veriyi sayar; tek sayıysa, boyutun saymadığı bir dolgu byte'ı gelir.

Dosyanın tamamı, verisi bir form türüyle başlayan tek bir `RIFF` bloğudur. [tone.wav](/tr/wav/) içinde:

```
00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
00000010: 1000 0000 0100 0100 401f 0000 803e 0000  ........@....>..
```

`7C 03 00 00` 892'dir: dosya boyutu (900) eksi `RIFF` başlığının 8 byte'ı. `WAVE` form türüdür. İçerideki ilk blok 0x0C'de 16 byte'lık `fmt `'dir: PCM, 1 kanal, 8.000 Hz. [WebP örneği](/tr/webp/) aynı dış biçime sahiptir: boyut alanı 228 der, yani 236 byte eksi 8, ardından `WEBP` gelir.

Üç RIFF formatını birbirinden ayıran, 8. ofsetteki form türüdür:

```
WAV  00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
AVI  00000000: 5249 4646 c649 0000 4156 4920 4c49 5354  RIFF.I..AVI LIST
WebP 00000000: 5249 4646 e400 0000 5745 4250 5650 3858  RIFF....WEBPVP8X
```

[AVI örneğinin](/tr/avi/) `C6 49 00 00` boyutu 18.886'dır: 18.894 byte eksi 8. Form türü `AVI ` bir boşlukla biter, çünkü her RIFF kodu tam dört byte'tır. WebP örneğinin içindeki ilk blok genişletilmiş başlık olan `VP8X`'tir.

Dolgu kuralı aynı WAV dosyasında görünür. 0x24'teki bir `LIST` bloğu iki metin alt bloğu taşır. İkincisi olan `ISFT` 9 byte der (`mkwav.py` ve bir NUL):

```
00000050: 0000 6d6b 7761 762e 7079 0000 6461 7461  ..mkwav.py..data
```

9 byte 0x5A'da biter, dolayısıyla 0x5B'deki byte `ISFT`'nin saymadığı bir dolgu byte'ıdır. Onu kapsayan `LIST` ise sayar: boyutu 48 = 4 (`INFO`) + 26 (`INAM`) + 17 (`ISFT`) + 1'dir. `data` bloğu ardından çift sayı olan 0x5C ofsetinde başlar. Dolgu byte'ını unutan bir okuyucu `data`'yı bir byte kaymış okur ve anlamsız veri görür.

RIFF, bir liste türü ve ardından başka bloklar taşıyan `LIST` bloklarıyla iç içe geçer. Bir AVI dosyası büyük ölçüde iç içe listelerden oluşur: başlıklar için `hdrl`, kareler için `movi` ve sonda bir `idx1` dizini.

32 bitlik boyut, bir RIFF dosyasını 4 GiB ile sınırlar. Uzun AVI kayıtları bunu OpenDML ile aşar: form türü `AVI ` olan ilk `RIFF` bloğundan sonra dosya, türü `AVIX` olan başka `RIFF` bloklarıyla devam eder. Büyük WAV dosyaları ise [RF64](/tr/rf64/) kullanır: `RIFF` yerine `RF64` ya da `BW64` yazar, boyutu `FF FF FF FF` yapar ve 64 bitlik boyutları bir `ds64` bloğunda tutar. RIFX, RIFF'in nadir görülen big-endian türevidir.

RIFF daha eski bir tasarımı izler: big-endian olan ve bloklarını bir `FORM` içinde toplayan 1985 tarihli IFF. [AIFF](/tr/aiff/) sesi onu bugün de kullanır. [CAF](/tr/caf/) blokları korur ve boyutu 64 bite genişletir. Byte'larını [AIFF, CAF ve RF64 yazısı](/tr/blog/aiff-caf-and-rf64-audio-files/) karşılaştırıyor.

## ISO BMFF kutuları: MP4, MOV, AVIF, HEIC

MP4, MOV, 3GP, AVIF ve HEIC'in arkasındaki yapı olan ISO temel medya dosya formatı bloklarına kutu der. Tasarımın kaynağı olan QuickTime ise onlara atom derdi. Her kutu 4 byte'lık big-endian bir boyut, 4 byte'lık bir tür ve yükten oluşur; burada boyut başlık dahil bütün kutuyu sayar.

[MP4 örneğinde](/tr/mp4/) üç üst düzey kutu ve küçük bir kutu daha var:

```
00000000: 0000 0020 6674 7970 6973 6f6d 0000 0200  ... ftypisom....
00000020: 0000 0304 6d6f 6f76 0000 006c 6d76 6864  ....moov...lmvhd
00000320: 696c 7374 0000 0008 6672 6565 0000 027f  ilst....free....
00000330: 6d64 6174 0000 0253 0605 ffff 4fdc 45e9  mdat...S....O.E.
```

`ftyp` 32 byte'tır (0x20), dolayısıyla `moov` 0x20'de başlar ve 772 byte'tır (0x304). `0x20 + 0x304` 0x324 eder; orada 8 byte'lık bir `free` kutusu durur. `mdat` 0x32C'de 639 byte medya verisiyle başlar ve 1.451 byte'lık dosyanın tam sonunda biter.

Kutular iç içe geçer. `moov`'un içinde codec tanımına giden yol `moov › trak › mdia › minf › stbl › stsd › avc1 › avcC` şeklinde sekiz düzey iner ve her düzey aynı boyut-tür başlığını kullanır. Okuyucu ağacı bir başlık okuyarak, tanıdığı kapsayıcılara inerek ve gerisini atlayarak dolaşır.

İki özel boyut vardır:

- **Boyut 1:** gerçek boyut türün hemen ardından 64 bitlik bir sayı olarak gelir. 4 GiB'tan büyük kutular içindir; uzun videolarda `mdat` için sık görülür.
- **Boyut 0:** kutu dosyanın sonuna kadar sürer. Böylece bir kayıt cihazı `mdat`'ı ne kadar uzun olacağını bilmeden yazmaya başlayabilir.

`ftyp` içindeki markalar okuyuculara hangi kuralların geçerli olduğunu söyler. MP4 örneği `isom` ve uyumlu markalar olarak `isom iso2 avc1 mp41` der. [QuickTime örneği](/tr/mov/) `qt  `, [AVIF örneği](/tr/avif/) `mif1 miaf MA1B` ile birlikte `avif`, [HEIC örneği](/tr/heic/) ise `mif1 miaf MiHB` ile birlikte `heic` der. Kutu sözdizimi aynı, sözcük dağarcığı farklı. Görsel kutularını [HEIC yazısı](/tr/blog/inside-a-heic-photo/) tek tek geziyor.

## Matroska ve WebM: EBML öğeleri

Matroska ve WebM, XML'in binary bir akrabası olan EBML'i kullanır. Her öğe, ikisi de değişken uzunluklu tamsayı olarak yazılmış bir kimlik ve bir boyut, ardından da veriden oluşur. İlk byte'taki baştaki sıfır bitlerinin sayısı tamsayının uzunluğunu verir: `1xxxxxxx` bir byte, `01xxxxxx xxxxxxxx` iki byte'tır ve bu böyle devam eder.

```
00000000: 1a45 dfa3 a342 8681 0142 f781 0142 f281  .E...B...B...B..
00000010: 0442 f381 0842 8288 6d61 7472 6f73 6b61  .B...B..matroska
00000020: 4287 8104 4285 8102 1853 8067 0100 0000  B...B....S.g....
00000030: 0000 04a5 114d 9b74 c0bf 841a 165c 924d  .....M.t.....\.M
```

`1A 45 DF A3`, 4 byte'lık bir kimlik olan EBML başlık kimliğidir. Boyutu `A3`'tür: en üst bit 1 olduğu için bir byte'lık bir tamsayıdır ve kalan yedi bit 35 verir. İçeride `42 86` (EBMLVersion) öğesinin boyutu `81`, yani bir byte, değeri 1'dir. `42 82` DocType'tır; boyutu `88` (8 byte) ve 8 byte `matroska` yazar. Bir WebM dosyasında burada `webm` yazar; okuyucular ikisini böyle ayırır.

0x28'deki Segment öğesi `18 53 80 67`'nin boyutu `01 00 00 00 00 00 04 A5`'tir: ilk byte olan `01`'in başında yedi sıfır vardır, dolayısıyla boyut 8 byte kaplar ve değeri 0x4A5, yani 1.189 byte'tır. Canlı kayıt yapan programlar gibi son boyutu bilmeyen yazıcılar tüm değer bitlerini 1 yapar; EBML bunu "bilinmeyen boyut" olarak tanımlar. Kimlikler uzunluk işaret bitlerini kimliğin parçası olarak korur; Segment kimliğinin daha küçük bir sayı olarak değil `18 53 80 67` olarak yazılmasının sebebi budur.

Değişken uzunluklu tamsayılar, binlerce minik öğeden oluşan bir formatta yer kazandırır. WebAssembly aynı takası [LEB128](/tr/glossary/leb128/) ile yapar; LEB128 devamı bir uzunluk öneki yerine her byte'ın en yüksek bitiyle işaretler.

## Ogg sayfaları: akışlar için çerçeveleme

Ogg rastgele erişim için değil akış için tasarlanmıştır. Veri sayfalara bölünür; her sayfanın, okuyucunun bir boşluktan sonra yeniden bulabileceği bir başlığı vardır: `OggS` yakalama deseni, bir sürüm, bir başlık türü, 64 bitlik bir granül konumu (codec'in tanımladığı bir zaman damgası), bir akış seri numarası, bir sayfa sıra numarası, bir CRC-32 ve bir segment (lacing) tablosu.

```
00000000: 4f67 6753 0002 0000 0000 0000 0000 0000  OggS............
00000010: 0000 0000 0000 0228 b572 0113 4f70 7573  .......(.r..Opus
00000020: 4865 6164 0101 3801 80bb 0000 0000 004f  Head..8........O
```

[Opus örneğinde](/tr/ogg/) 5. ofsetteki başlık türü `02`, yani "akışın başı"dır. 0x16'daki CRC `02 28 B5 72`'dir. 0x1A'daki byte tek segment olduğunu söyler, 0x1B'deki segment değeri ise `13`, yani 19 byte'tır: ardından gelen `OpusHead` paketinin tam boyutu. Sonraki sayfa hemen arkasından, 0x2F'de başlar. 255 değeri paketin sonraki segmentte devam ettiğini gösterir; böylece her boyuttaki paket, her 255 byte için bir byte ile tanımlanır.

Her sayfa kendi yakalama desenini ve CRC'sini taşıdığı için bir oynatıcı akışa ortasından katılabilir: `OggS` arar, CRC'yi kontrol eder ve devam eder.

## FLAC meta veri blokları: tek byte, iki anlam

FLAC `fLaC` ve bir meta veri blokları zinciriyle başlar. Her blok başlığı 4 byte'tır: bunun son blok olup olmadığını söyleyen bir bit, yedi bitlik tür ve 24 bitlik big-endian bir uzunluk.

```
00000000: 664c 6143 0000 0022 0200 0200 0000 5300  fLaC..."......S.
```

4. ofsetteki `00` "son blok değil, tür 0 (STREAMINFO)" demektir; `00 00 22` ise 34 byte'tır. 0x2A'daki sonraki başlık `03 00 00 12`'dir: tür 3, 18 byte'lık bir arama tablosu. Ses çerçeveleri, ilk biti 1 olan bloktan sonra gelir. "Son" bayrağını tür byte'ına koymak bir sonlandırıcıdan tasarruf sağlar ve okuyucunun bayrağı görür görmez taramayı bırakmasına izin verir.

## GLB blokları: bir JSON bloğu ve bir binary blok

Binary glTF 2.0 bir 3B sahneyi tek dosyaya sarar: 12 byte'lık bir başlık (`glTF`, sürüm 2, toplam uzunluk), ardından 4 byte'lık little-endian uzunluk, 4 byte'lık tür ve veriden oluşan bloklar. Bloklar 4 byte'a hizalanır: JSON boşlukla, binary veri sıfırla doldurulur.

```
00000000: 676c 5446 0200 0000 9807 0000 3404 0000  glTF........4...
00000010: 4a53 4f4e 7b22 6173 7365 7422 3a7b 2267  JSON{"asset":{"g
00000440: 3430 7d5d 7d20 2020 4803 0000 4249 4e00  40}]}   H...BIN.
```

[glTF örneğinde](/tr/gltf/) başlık 1.944 byte der (`98 07 00 00`). JSON bloğu 1.076 byte'tır (`34 04 00 00`) ve üç dolgu boşluğuyla biter. Binary blok 0x448'de 840 uzunluğu (`48 03 00 00`) ve `BIN\0` türüyle başlar ve dosyanın tam sonunda biter. JSON ağları tanımlar ve binary bloğun içini byte ofseti ve uzunlukla gösterir.

## Türevler yan yana

| Format | Blok | Düzen | Uzunluk genişliği | Uzunluğun saydığı | Byte sırası | Kontrol |
|---|---|---|---|---|---|---|
| PNG | chunk | uzunluk, tür, veri, CRC | 32 bit | yalnızca veri | big | blok başına CRC-32 |
| RIFF (WAV, WebP, AVI) | chunk | tür, uzunluk, veri, dolgu | 32 bit | yalnızca veri, dolgu hariç | little | yok |
| AIFF | chunk | tür, uzunluk, veri, dolgu | 32 bit | yalnızca veri, dolgu hariç | big | yok |
| CAF | chunk | tür, uzunluk, veri | 64 bit | yalnızca veri | big | yok |
| ISO BMFF (MP4, MOV, AVIF, HEIC) | kutu / atom | boyut, tür, yük | 32 bit, 64 bit kaçış | bütün kutu | big | yok |
| Matroska / WebM | öğe | kimlik, boyut, veri | değişken (1–8 byte) | yalnızca veri | big | isteğe bağlı CRC-32 öğesi |
| Ogg | sayfa | başlık, segment tablosu, segmentler | segment byte'ları | segment başına | little | sayfa başına CRC-32 |
| FLAC | meta veri bloğu | son bayrağı + tür, uzunluk, veri | 24 bit | yalnızca veri | big | çerçevelerde CRC-8 ve CRC-16 |
| GLB | chunk | uzunluk, tür, veri | 32 bit | yalnızca veri | little | yok |

## Kapsayıcılar nerede bozulur

Zayıf nokta uzunluk alanıdır ve her okuyucunun ona güvenmemesi gerekir.

- **Dosyanın sonunu aşan bir uzunluk.** Yarım kalmış bir indirme, son bloğun uzunluğunu verinin ötesini gösterir hâlde bırakır. Bu sitenin ayrıştırıcıları tamponun ötesini okumak yerine alanı dosyanın sonunda keser ve işaretler.
- **Üst bloğa sığmayan bir uzunluk.** `moov`'un içinde olup `moov`'un kendisinden büyük olduğunu iddia eden bir kutu ya bozuktur ya da kasıtlı hazırlanmıştır. Okuyucular alt blokları üst bloğun sınırları içinde tutmalıdır.
- **Sıfır uzunluklu döngüler.** Uzunluğu okuyucuyu başladığı yere geri getiren bir blok sonsuz döngüye yol açar. Okuyucu her zaman ileri gitmelidir.
- **Derin iç içe geçme.** Özyinelemeli formatlar bir derinlik sınırına ihtiyaç duyar; yoksa kasıtlı hazırlanmış bir dosya yığını tüketir.
- **Hiçbir bloğun göstermediği veri.** Son bloktan sonraki ya da bloklar arasındaki byte'lar normal bir okuyucu için görünmezdir. Orada nelerin saklanabileceğini [adli analiz yazısı](/tr/blog/file-forensics-overlays-polyglots-carving/) gösteriyor.

Sıkıştırma genellikle tek bir bloğun içinde durur: PNG zlib akışını `IDAT` bloklarında, MP4 kodlanmış videoyu `mdat`'ta tutar. Bu yüklere [sıkıştırma yazısı](/tr/blog/compression-inside-files/) bakıyor; okuyucuların dış kapsayıcıyı ilk byte'larından nasıl tanıdığını ise [dosya imzaları rehberi](/tr/blog/file-signatures-guide/) gösteriyor.

## Sık sorulan sorular

### Chunk, kutu ve atom arasındaki fark nedir?

Yalnızca ad. PNG ve RIFF chunk, ISO temel medya formatı kutu (box), ISO formatının içinden çıktığı QuickTime ise atom der. Üçü de bir tür ve bir uzunluk, ardından veriden oluşur. Düzenler byte sırasında, alan sırasında ve uzunluğun başlığı içerip içermediğinde ayrılır.

### Bir RIFF bloğunda neden bazen fazladan bir byte olur?

RIFF blokları çift ofsetlere hizalar. Bir bloğun verisi tek uzunluktaysa ardından bir dolgu byte'ı gelir. Bloğun kendi boyut alanı dolguyu saymaz ama üst bloğun boyutu sayar.

### Bir MP4 dosyası 4 GB'tan büyük kutuları nasıl saklar?

32 bitlik boyutu 1 yapar ve gerçek boyutu kutu türünün hemen ardından 64 bitlik bir sayı olarak yazar. Boyut 0 ise kutunun dosyanın sonuna kadar sürdüğü anlamına gelir.

### Bir okuyucu anlamadığı blokları atlayabilir mi?

Evet, tasarımın amacı bu. Uzunluk ne kadar atlanacağını söyler. PNG bunun üstüne bir kural ekler: türü büyük harfle başlayan bilinmeyen bir blok kritiktir ve çözücü onu atlamak yerine durmalıdır.
