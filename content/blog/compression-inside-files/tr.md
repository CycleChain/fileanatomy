---
title: Dosyaların içinde sıkıştırma: Deflate, zlib, gzip ve dahası
description: Sıkıştırılmış byte'lar PNG, PDF, ZIP, DOCX, gzip ve 7z dosyalarında nerede durur; Deflate, zlib, gzip, LZMA2 ve zstd başlıklarından nasıl tanınır.
date: 2026-12-11
updated: 2026-12-26
tags: sıkıştırma, deflate, zlib, gzip, lzma, zstd, entropi
formats: zip, gzip, png, pdf, docx, sevenzip, xz, lzma, blend
---

Dosya formatlarının çoğu dosyanın tamamını sıkıştırmaz. Bir parçasını sıkıştırır; örneğin bir PNG'nin piksellerini, bir PDF'in sayfa içeriğini ya da bir ZIP arşivinin her kaydını. Çevresindeki yapıyı ise okunabilir bırakır. PNG, PDF, ZIP, DOCX ve gzip'in altındaki algoritma aynıdır: [Deflate](/tr/glossary/deflate/). Üç farklı biçimde sarılır: ZIP içinde çıplak, PNG ve PDF içinde iki byte'lık bir zlib başlığıyla, `.gz` dosyalarında ise on byte'lık bir gzip başlığıyla. Daha yeni formatlar LZMA2 (7-Zip, xz) ya da Zstandard kullanır. Her sarmalayıcı tanınabilir byte'larla başlar ve sıkıştırılmış verinin kendine özgü, ölçülebilir bir izi vardır: entropisi byte başına 8 bite yakındır. Bu yazı her durumu bu sitedeki örneklerden alınmış byte'larla gösteriyor.

## gzip, Deflate ve zlib farkı

Deflate sıkıştırılmış verinin kendisidir; zlib, Deflate'e 2 byte'lık bir başlık ve bir Adler-32 sağlaması ekler; gzip ise Deflate'e 10 byte'lık bir başlık ve CRC-32 ile uzunluğu taşıyan 8 byte'lık bir kapanış ekler. Aynı Deflate akışı üç sarmalayıcıya da uyar. Biri diğerine dönüştürülürken yeniden sıkıştırılmaz; yalnızca başlık ve kapanış yeniden yazılır.

| | Deflate | zlib | gzip |
|---|---|---|---|
| Belirtim | RFC 1951 | RFC 1950 | RFC 1952 |
| Başlık | yok | 2 byte, genellikle `78 01`, `78 5E`, `78 9C` ya da `78 DA` | 10 byte: `1F 8B 08`, bayraklar, 4 byte'lık zaman, XFL, OS |
| Sağlama | yok | sıkıştırılmamış verinin Adler-32'si, 4 byte, big-endian | sıkıştırılmamış verinin CRC-32'si, 4 byte, little-endian |
| Uzunluk | yok | yok | 2^32'ye göre modu alınmış sıkıştırılmamış boyut, 4 byte, little-endian |
| En az ek yük | 0 byte | 6 byte | 18 byte |
| Bulunduğu yer | ZIP kayıtları, zlib ve gzip'in içi | PNG, PDF, HTTP `deflate` | `.gz` ve `.tgz` dosyaları, HTTP `gzip` |

Aşağıdaki bölümler her sarmalayıcıyı gerçek bir dosyada gösteriyor.

## Tek algoritma, üç sarmalayıcı

RFC 1951'de tanımlanan Deflate, LZ77'yi (tekrarlanan bir byte dizisini daha önceki bir kopyaya geri başvuruyla değiştirmek) Huffman kodlamasıyla (sık görülen sembollere daha kısa kodlar vermek) birleştirir. Bir Deflate akışı bloklardan oluşur. Her blok üç bitle başlar: son blok olup olmadığını söyleyen bir bit ve türünü veren iki bit. Tür; saklanmış (sıkıştırılmamış), belirtimdeki sabit Huffman tablolarıyla sıkıştırılmış ya da tabloları bloğun içinde gönderilen sıkıştırılmış olabilir.

Deflate'in başlığı, sağlaması ve uzunluk bilgisi yoktur. Bunları sarmalayıcılar ekler.

### ZIP içinde çıplak Deflate

Sıkıştırma yöntemi 8 olan bir ZIP kaydı, yerel başlığının hemen ardından çıplak bir Deflate akışı taşır. Deflate'te eksik olanları ZIP başlıkları taşır: sıkıştırılmış boyut, sıkıştırılmamış boyut ve sıkıştırılmamış verinin [CRC-32](/tr/glossary/crc-32/) değeri. [ZIP örneğindeki](/tr/zip/) ikinci kayıt olan `notes/readme.md` yöntem 8, sıkıştırılmış boyut 20, sıkıştırılmamış boyut 121 der:

```
00000040: 0800 0060 8a5d 80e7 521b 1400 0000 7900  ...`.]..R.....y.
00000050: 0000 0f00 0000 6e6f 7465 732f 7265 6164  ......notes/read
00000060: 6d65 2e6d 6453 56f0 cb2f 492d e62a 49cd  me.mdSV../I-.*I.
00000070: 2e4a 2c52 a01b c505 0050 4b01 0214 0314  .J,R.....PK.....
```

0x65'teki `53 56 F0`'dan 0x78'deki `00`'a kadar 20 byte, 121 byte'a açılır: bir başlık satırı ve 16 kez tekrarlanan "tekrar" sözcüğü. LZ77 ilk "tekrar "ı bir kez saklar, sonraki her tekrarı kısa bir geri başvuru olarak yazar; veri boyutunun altıda birine iner. İlk kayıt olan `hello.txt` yalnızca 17 byte'tır ve yöntem 0 ile saklanmıştır: sıkıştırmak hiçbir şey kazandırmazdı.

### PNG ve PDF içinde zlib

zlib (RFC 1950) iki byte'lık bir başlık ve sıkıştırılmamış verinin dört byte'lık Adler-32 sağlamasını ekler. İlk byte olan CMF neredeyse her zaman `78`'dir: yöntem 8 (Deflate) ve 32 KiB'lık bir pencere. İkinci byte olan FLG, 16 bitlik `CMF × 256 + FLG` değeri 31'e tam bölünecek şekilde seçilir; en üstteki iki biti de sıkıştırıcının ne kadar uğraştığını kaydeder. Bu, sık görülen başlangıçların kısa bir listesini verir:

| Byte'lar | Sıkıştırma düzeyi ipucu |
|---|---|
| `78 01` | en hızlı |
| `78 5E` | hızlı |
| `78 9C` | varsayılan |
| `78 DA` | en yüksek |

Bu sitedeki iki örnek de bunu gösteriyor. [PNG örneğinin](/tr/png/) 0x48'deki `IDAT` bloğunun verisi `78 DA` ile, yani en yüksek sıkıştırmayla başlar:

```
00000048: 0000 0029 4944 4154 78da 0dc7 3101 0000  ...)IDATx...1...
00000058: 0cc2 3084 210c 6115 5159 5bbe 24b1 7191  ..0.!.a.QY[.$.q.
00000068: 98d4 d655 fa99 9d9b ec83 c521 7817 f217  ...U.......!x...
00000078: c159 a80b                                .Y..
```

41 byte, 52 byte'a açılır: 4×4 RGB bir görüntünün dört satırı; her satırda bir filtre türü byte'ı ve 12 byte renk. zlib akışının son dört byte'ı olan 0x75'teki `17 F2 17 C1`, bu 52 byte'ın Adler-32 değeridir; ardından PNG bloğunun kendi CRC-32'si `59 A8 0B 3A` gelir. Dikkat: PNG CRC'si sıkıştırılmış byte'ları, Adler-32 ise açılmış byte'ları kapsar.

[PDF örneğindeki](/tr/pdf/) 6 numaralı nesne `/Filter /FlateDecode` taşıyan bir akıştır ve verisi varsayılan düzeyi gösteren `78 9C` ile başlar:

```
000001b0: 656e 6774 6820 3332 202f 4669 6c74 6572  ength 32 /Filter
000001c0: 202f 466c 6174 6544 6563 6f64 6520 3e3e   /FlateDecode >>
000001d0: 0a73 7472 6561 6d0a 789c 3350 3050 3054  .stream.x.3P0P0T
```

32 sıkıştırılmış byte 27 byte'a açılır: `0 0 1 rg 40 40 120 30 re f`, bir dikdörtgeni dolduran bir çizim komutu. Sıkıştırma bu akışı beş byte büyüttü. zlib'in 6 byte'lık ek yükü ve kısa bir metni Huffman kodlarıyla tanımlamanın maliyeti, LZ77'nin neredeyse hiç tekrar içermeyen 27 byte'ta bulabileceklerinden ağır basar. Boyutuna bakmadan her akışı sıkıştıran yazıcılar bu bedeli öder.

### gzip

gzip'in (RFC 1952) on byte'lık bir başlığı, isteğe bağlı alanları, Deflate akışı ve bir CRC-32 ile 2^32'ye göre modu alınmış sıkıştırılmamış boyutu taşıyan sekiz byte'lık bir kapanışı vardır. [gzip örneği](/tr/gzip/) isteğe bağlı alanların hepsini kullanır:

```
00000000: 1f8b 081e 00b8 3869 0203 0800 4641 0400  ......8i....FA..
00000010: 6465 6d6f 616e 6174 6f6d 792e 7478 7400  demoanatomy.txt.
00000020: 6d61 6465 2066 6f72 2066 696c 6561 6e61  made for fileana
00000030: 746f 6d79 2e63 6f6d 004e fc73 cbcc 4955  tomy.com.N.s..IU
```

`1F 8B` imzadır, `08` Deflate demektir, `1E` bayrak byte'ı ise dört seçeneği açar: başlık CRC'si, ek alan, özgün dosya adı ve yorum. `00 B8 38 69` değiştirilme zamanı 2025-12-10 00:00:00 UTC'dir. Ardından ek alan (8 byte), `anatomy.txt` adı, `made for fileanatomy.com` yorumu ve 0x39'da 16 bitlik bir başlık CRC'si gelir. Deflate akışı 0x3B'de başlar ve 58 byte sürer. 0x75'teki kapanış `0x2D37E57B` CRC-32 değerini ve `E4 00 00 00`, yani 228 byte boyutunu tutar. Bu dosya adının ve zaman damgasının neden önemli olduğunu [meta veri yazısı](/tr/blog/file-metadata-and-privacy/) anlatıyor.

Başlıkta gözden kaçması kolay iki byte var: 8. ofsetteki `02` XFL'dir, "en yüksek sıkıştırma" anlamına gelir; 9. ofsetteki `03` ise işletim sistemidir, Unix. Dosyanın son satırı Deflate akışının sonunu ve kapanışı tutar:

```
00000070: b7a1 a311 007b e537 2de4 0000 00         .....{.7-....
```

`7B E5 37 2D`, little-endian yazılmış CRC-32'dir; `E4 00 00 00` ise boyuttur.

## HTTP'de gzip ve deflate

`Content-Encoding: gzip`, yanıt gövdesinin `1F 8B` başlığı ve CRC-32 kapanışıyla eksiksiz bir gzip dosyası olduğunu söyler. `Content-Encoding: deflate` ise adına rağmen çıplak Deflate değil, `78` ile başlayan bir zlib akışı demektir. İlk dönemlerde bazı sunucular bu etiketle çıplak Deflate gönderdi; bu yüzden yaygın tarayıcılar iki biçimi de kabul eder ve ilk iki byte'a bakarak karar verir. Sunucuların neredeyse her zaman `gzip`'i ya da istemci `Accept-Encoding` içinde listelediğinde Brotli'yi (`br`) seçmesinin nedeni bu belirsizliktir. İki kodlama da aynı Deflate verisini taşır; boyut farkı yalnızca gzip çerçevesinin fazladan 12 byte'ıdır.

Kütüphane adları karışıklığı artırır. Hangi çağrı hangi sarmalayıcıyı yazar:

| Sarmalayıcı | Python `zlib` (`wbits`) | Node.js `zlib` | PHP |
|---|---|---|---|
| çıplak Deflate | `-15` | `deflateRawSync` | `gzdeflate` |
| zlib | `15` (varsayılan) | `deflateSync` | `gzcompress` |
| gzip | `31` | `gzipSync` | `gzencode` |

PHP'nin `gzcompress` fonksiyonu gzip değil zlib yazar. Python'da `zlib.decompress(data, 47)` hem zlib hem gzip okur, çünkü `wbits` = 32 + 15 başlığın otomatik algılanmasını ister.

## Sıkıştırılmış byte'lar nerede durur

| Format | Sıkıştırılan | Yöntem | Sarmalayıcı | Başlangıç |
|---|---|---|---|---|
| PNG | birleştirilmiş tüm `IDAT` verisi | Deflate | zlib | ilk `IDAT`'ta `78 xx` |
| PDF | `/FlateDecode` taşıyan her akış | Deflate | zlib | `stream`'den sonra `78 xx` |
| ZIP, DOCX, XLSX, PPTX, APK, JAR | her kayıt ayrı ayrı | çoğunlukla Deflate (yöntem 8) ya da saklanmış (0) | yok (çıplak) | işaret yok; yöntem alanını okuyun |
| gzip (`.gz`, `.tgz`) | girdinin tamamı | Deflate | gzip | `1F 8B 08` |
| 7-Zip | paketlenmiş akışlar, çoğu zaman birkaç dosya birlikte | LZMA2, LZMA ve diğerleri | 7z başlıkları | başlıktaki kodlayıcı kimliği |
| [XZ](/tr/xz/) (`.xz`, `.txz`) | girdinin tamamı | LZMA2 | xz | `FD 37 7A 58 5A 00` |
| [LZMA](/tr/lzma/) (`.lzma`, `.tlz`) | girdinin tamamı | LZMA | 13 byte'lık bir başlık | yok; çoğu zaman `5D 00 00` |
| Zstandard (`.zst`, sıkıştırılmış `.blend`) | girdinin tamamı | zstd | zstd çerçevesi | `28 B5 2F FD` |
| bzip2 | girdinin tamamı | Burrows-Wheeler | bzip2 | `42 5A 68` (`BZh`) |

Üç desen öne çıkıyor. Ofis dosyaları ve APK'ler her kaydı ayrı sıkıştırır; böylece bir kayıt diğerleri açılmadan okunabilir. gzip ve xz tek bir akışı sıkıştırır; bir tar arşivinin `.tar.gz` olmasının sebebi budur: tar paketler, gzip sıkıştırır. 7-Zip varsayılan olarak birkaç dosyayı tek bir "katı" (solid) akış olarak sıkıştırır; bu, dosyalar arasındaki tekrarı bulur ama son dosyayı okumak için öncekileri açmak gerekir.

[7-Zip örneğinde](/tr/sevenzip/) 0x20'deki paketlenmiş akış 50 byte'tır. Başlık, `21` kodlayıcısıyla, yani 4 KB sözlüklü LZMA2 ile 46 byte'a açılan ve 21 ile 25 byte'lık iki dosya taşıyan tek bir klasör tanımlar. Burada da "sıkıştırılmış" veri girdiden büyüktür; yine girdi çok küçük olduğu için.

## Saklanmış kayıtlar: ne zaman sıkıştırmamalı

Sıkıştırmanın sabit bir maliyeti vardır: başlıklar, Huffman tabloları ve minik girdilerde özgün veriden büyük bir akış. Formatlar bunu üç yolla çözer:

- **Kayıt başına seçim.** ZIP her kaydın saklanmasına (yöntem 0) izin verir. ZIP örneğindeki `hello.txt` saklanmıştır: 17 byte girer, 17 byte çıkar.
- **Saklanmış bloklar.** Bir Deflate kodlayıcı, sıkıştırma işe yaramadığında veriyi büyütmek yerine 5 byte'lık blok başlığı maliyetiyle saklanmış bir blok yazabilir.
- **Saklamayı zorunlu kılan kurallar.** EPUB, ilk kaydı olan `mimetype`'ın saklanmasını zorunlu tutar; böylece medya türü 38. ofsette sıkıştırılmamış durur ve bir araç onu açıcıya ihtiyaç duymadan okuyabilir. Ayrıntılar [ZIP yazısında](/tr/blog/why-zip-is-read-from-the-end/).

Bir DOCX ya da APK içindeki JPEG fotoğraflar ya da MP4 video gibi zaten sıkıştırılmış veri Deflate'ten bir şey kazanmaz; iyi yazıcılar onları saklar.

## Sıkıştırılmış veriyi entropisinden tanımak

Shannon entropisi, 256 byte değerinin ne kadar eşit kullanıldığını byte başına bit olarak ölçer. Metin küçük bir değer kümesini eşit olmayan biçimde kullanır ve düşük puan alır. İyi bir sıkıştırma tahmin edilebilirliği ortadan kaldırır; çıktısı rastgeleye yakın görünür ve 8'e yakın puan alır.

[DOCX örneği](/tr/docx/) bunu ölçülebilir kılıyor. `word/theme/theme1.xml` kaydı, Deflate'in 991 byte'a, yani özgün boyutun %22,6'sına indirdiği 4.391 byte'lık bir XML'dir. Bu sitenin entropi fonksiyonu şu değerleri verir:

| Byte'lar | Boyut | Entropi |
|---|---|---|
| theme1.xml, açılmış | 4.391 byte | byte başına 4,95 bit |
| theme1.xml, DOCX içinde sıkıştırılmış | 991 byte | byte başına 7,76 bit |
| [PPTX örneğinin](/tr/pptx/) tamamı | 28.201 byte | byte başına 7,78 bit |

PPTX dosyası neredeyse tamamen Deflate çıktısıdır; bu yüzden dosyanın tamamı sıkıştırılmış veri gibi puan alır. Üç uyarı geçerlidir:

- **Kısa girdiler 8'e ulaşamaz.** n byte'lık bir girdide entropi log2(n)'i aşamaz. 32 byte'lık bir akış ne kadar rastgele olursa olsun byte başına en fazla 5 bit alır.
- **Şifrelenmiş veri de aynı puanı alır.** Yüksek [entropi](/tr/glossary/entropy/) "sıkıştırılmış ya da şifrelenmiş" der, hangisi olduğunu söylemez.
- **Düşük entropi sıkıştırılmamış demek değildir.** Saklanmış ZIP kayıtları ve BMP pikselleri sıkıştırılmamıştır ve her puanı alabilir.

Bu site, sona eklenmiş veriyi raporlarken entropiyi bir ipucu olarak kullanır: byte başına 7,5 bitin üzerinde "büyük olasılıkla sıkıştırılmış ya da şifrelenmiş", 4'ün altında "büyük olasılıkla metin, tablo ya da dolgu" der. "Büyük olasılıkla" der, çünkü entropi tek başına ikisini de kanıtlamaz.

## Sıkıştırmadan önce ve sonra sağlamalar

Sıkıştırılmış formatların iki şeyi bilmesi gerekir: sıkıştırılmış byte'ların sağlam geldiğini ve açmanın özgün veriyi ürettiğini. Formatlar farklı seçimler yapar:

- **ZIP:** sıkıştırılmamış verinin CRC-32'si, yerel başlıkta ve merkezi dizinde.
- **gzip:** sıkıştırılmamış verinin CRC-32'si ve 2^32'ye göre uzunluğu, kapanışta.
- **zlib:** sıkıştırılmamış verinin Adler-32'si; CRC-32'den hızlı hesaplanır ama kısa girdilerde daha zayıftır.
- **PNG:** her bloğun sıkıştırılmış byte'larının CRC-32'si, ayrıca içeride zlib Adler-32'si.
- **7-Zip:** açılmış her dosyanın CRC-32'si ve başlıkların CRC'leri.

Açmadan sonra bir uyuşmazlık genellikle bozuk bir dosya, şifrelenmiş bir kayıt için yanlış parola ya da okuyucudaki bir hata anlamına gelir. Bu site her sağlamanın geçerli olup olmadığını alanın yanında işaretler.

## Zstandard, LZMA2 ve diğerleri

Deflate 1990'ların başından kalmadır ve 32 KiB'lık bir pencereyle sınırlıdır. Yeni yöntemler bellek karşılığında oran ya da hız kazandırır:

- **LZMA ve LZMA2** (7-Zip, xz) büyük sözlükler ve aralık kodlaması kullanır; sıkıştırma daha yavaş olsa da genellikle Deflate'ten çok daha iyi sıkıştırır.
- **Zstandard** (`28 B5 2F FD`) Deflate'e benzer oranları çok daha yüksek hızda ya da yüksek düzeylerde daha iyi oranlar sunar. Blender 3.0 ve sonrası, Compress seçeneği açıkken zstd ile sıkıştırılmış `.blend` dosyaları yazar. Böyle bir dosyayı burada açtığınızda bu site önce onu açar ve içteki Blender dosyasını gösterir; tüm ofsetler açılmış byte'lara göredir.
- **Brotli**, WOFF2 yazı tiplerinde ve HTTP'de kullanılır ve çıplak hâliyle kendine ait bir sihirli sayısı yoktur; WOFF2'nin onu `wOF2` ile başlayan bir başlıkla sarmasının sebebi budur.

Kuantizasyon başka bir şeydir. Yapay zekâ modellerinin ağırlıkları bu yöntemlerle pek küçülmez; [GGUF dosyaları](/tr/blog/inside-gguf-and-safetensors-files/) bunun yerine her sayıyı daha az bitle saklar. Bu, kesinlik kaybettirir ve hiçbir okuyucu onu geri getiremez.

## Sıkıştırma bombaları ve sınırlar

Küçük bir sıkıştırılmış akış muazzam büyüklüğe açılabilir: Deflate'in en uzun geri başvurusu birkaç bitle 258 byte kopyalar; bu yüzden aynı byte'ın uzun tekrarları binde bir oranının ötesinde sıkışır. Bunun için hazırlanmış bir dosya, ona güvenen bir okuyucunun belleğini tüketir. Dikkatli okuyucular çıktı boyutunu sınırlar. Bu sitenin açıcısı 64 MiB'ta durur ve yarıda kalan bir akışı öyle raporlar. Arşivdeki bir dosya açılınca bunu aşıyorsa İçerik sekmesinden açılmaz.

Bilinmesi gereken başka sınırlar: gzip'in boyut alanı 4 GiB'ta başa döner; büyük dosyalarda gerçek boyut değil yalnızca bir kontroldür. Bir `.gz` dosyası arka arkaya birkaç üye taşıyabilir ve bazı okuyucular ilkinden sonra durur. Bir PNG'nin `IDAT` verisi de birçok bloğa bölünmüş olabilir; çözücünün açmadan önce onları birleştirmesi gerekir.

## Sık sorulan sorular

### Deflate, zlib ve gzip arasındaki fark nedir?

Deflate sıkıştırma algoritmasıdır. zlib bir Deflate akışını 2 byte'lık bir başlık ve bir Adler-32 sağlamasıyla sarar. gzip onu zaman damgası ve isteğe bağlı ad ile yorum taşıyan 10 byte'lık bir başlıkla, ayrıca bir CRC-32 ve boyut kapanışıyla sarar. ZIP kayıtları ise boyutları ve CRC'yi ZIP başlıklarında tutan çıplak Deflate kullanır.

### Sıkıştırılmış veriyi şifrelenmiş veriden nasıl ayırırım?

Yalnızca entropiyle ayıramazsınız: ikisi de byte başına 8 bite yakın puan alır. Bunun yerine yapıya bakın. Bir zlib başlığı (`78 9C`, `78 DA`), bir gzip imzası, bir ZIP yöntem alanı ya da bir 7-Zip kodlayıcı kimliği sıkıştırılmış der. Bir şifreleme bayrağı, bir AES kodlayıcı kimliği ya da bir formatın şifreleme başlığı şifrelenmiş der.

### Sıkıştırılmış bir dosya neden bazen özgününden büyük olur?

Her sıkıştırılmış akışın sabit bir ek yükü vardır; kısa ya da rastgele girdide kaldırılacak tekrar azdır. PDF örneğinde 27 byte'lık bir çizim komutu FlateDecode'dan sonra 32 byte oldu. İzin veren formatlar böyle veriyi sıkıştırmadan saklar.

### Verinin başındaki 78 9C ne anlama gelir?

Bir zlib başlığıdır: 32 KiB pencereli, varsayılan sıkıştırma düzeyinde Deflate. `78 01` ve `78 DA` aynı başlığın en hızlı ve en yüksek düzey ipuçlarıyla yazılmış hâlleridir.
