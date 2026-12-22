---
title: En küçük geçerli dosyalar: 25 format için ölçüm
description: 25 format için en küçük dosyaları elle yazıp bu sitenin ayrıştırıcılarından geçirdik: WebAssembly 8 byte, ZIP 22, PNG 67, PDF 298, tar 1.536 byte.
date: 2026-12-11
updated: 2026-12-22
tags: özgün veri, minimal dosyalar, dosya formatları, ayrıştırıcılar, ölçüm
formats: wasm, gzip, tga, zip, rar, gif, obj, macho, sevenzip, svg, flac, wav, gltf, class, bmp, elf, png, ico, mp3, dds, mp4, pdf, pe, sqlite, tar
---

Ölçtüğümüz en küçük geçerli dosya 8 byte'lık boş bir WebAssembly modülüdür: `00 61 73 6D 01 00 00 00`. Onu 20 byte'lık bir gzip dosyası, 21 byte'lık bir TGA görüntüsü ve 22 byte'lık boş bir ZIP arşivi izler. Sıfır byte'lık bir dosya daha da küçüktür, ama imzası yoktur; bu yüzden hiçbir araç onun hangi formatta olması gerektiğini söyleyemez.

Türe göre en küçük görüntü 21 byte'lık bir TGA'dır (GIF 29, BMP 58, PNG 67), en küçük arşiv 22 byte'lık bir ZIP, bunların içinde en küçük ses dosyası örnek içermeyen 42 byte'lık bir FLAC (WAV 44, tek bir MP3 çerçevesi 96), çalışacak biçimde düzenlenmiş en küçük program ise 132 byte'lık bir ELF'tir. 25 format için yazabildiğimiz en küçük, yapısal olarak eksiksiz dosyayı byte byte yazdık ve her birini bu sitenin byte haritalarında kullandığı ayrıştırıcılardan geçirdik. Tek sayfalık bir PDF 298 byte, bölümü olmayan bir Windows PE başlığı 328 byte, tek sayfalık bir SQLite veritabanı 512 byte, boş bir dosya içeren bir tar arşivi ise 1.536 byte gerektirir; çünkü tar 512 byte'lık bloklarla çalışır. Aşağıdaki tablo 26 dosyanın (ELF'in iki dosyası var) tamamını, her birinin nasıl yapıldığını ve son byte'ı sildiğimizde ayrıştırıcının bunu fark edip etmediğini listeliyor.

## Sonuçlar

Boyuta göre sıralı. "Bir byte eksik fark edildi" sütunu, dosyanın son byte'ı silindiğinde ayrıştırıcının bir sorun raporlayıp raporlamadığını söyler.

| Format | Byte | Dosyanın içeriği | Bir byte eksik fark edildi |
|---|---|---|---|
| [WebAssembly](/tr/wasm/) | 8 | `\0asm` ve sürüm 1, bölüm yok (boş modül) | hayır |
| [gzip](/tr/gzip/) | 20 | 10 byte'lık başlık, boş Deflate akışı (`03 00`), CRC-32 ve boyut | evet |
| [TGA](/tr/tga/) | 21 | 18 byte'lık başlık, 24 bitlik tek piksel, alt bilgi yok | evet |
| [ZIP](/tr/zip/) | 22 | yalnızca merkezi dizin sonu kaydı (boş arşiv) | evet |
| [RAR](/tr/rar/) | 24 | RAR 5 imzası, ana arşiv başlığı, arşiv sonu başlığı | evet |
| [GIF](/tr/gif/) | 29 | `GIF89a`, 1×1 görüntü, renk tablosu yok, üç LZW kodu, sonlandırıcı | evet |
| [OBJ](/tr/obj/) | 31 | üç köşe ve bir üçgen, sonda satır sonu yok | hayır |
| [Mach-O](/tr/macho/) | 32 | x86-64 için 64 bitlik başlık, MH_EXECUTE, sıfır yükleme komutu | evet |
| [7-Zip](/tr/sevenzip/) | 32 | sıfır uzunluklu sonraki başlığı olan imza başlığı (boş arşiv) | hayır |
| [SVG](/tr/svg/) | 41 | `<svg xmlns="http://www.w3.org/2000/svg"/>` | evet |
| [FLAC](/tr/flac/) | 42 | `fLaC` ve tek STREAMINFO bloğu, sıfır örnek, çerçeve yok | evet |
| [WAV](/tr/wav/) | 44 | RIFF/WAVE, 16 byte'lık PCM `fmt ` bloğu, boş `data` bloğu | evet |
| [glTF (GLB)](/tr/gltf/) | 48 | GLB başlığı ve tek JSON bloğu, `{"asset":{"version":"2.0"}}` | evet |
| [Java class](/tr/class/) | 53 | `java/lang/Object`'i genişleten `A` sınıfı, dört sabit havuzu kaydı | evet |
| [BMP](/tr/bmp/) | 58 | 1×1, 24 bitlik piksel, BITMAPINFOHEADER, 4 byte'a doldurulmuş satır | evet |
| [ELF](/tr/elf/) | 64 | yalnızca ELF64 başlığı, ET_REL, segment ve bölüm yok | evet |
| [PNG](/tr/png/) | 67 | 1×1 gri piksel: imza, `IHDR`, tek `IDAT`, `IEND` | evet |
| [ICO](/tr/ico/) | 70 | 1×1, 32 bitlik tek görüntü: dizin, BITMAPINFOHEADER, piksel, AND maskesi | hayır |
| [MP3](/tr/mp3/) | 96 | tek MPEG-1 Layer III çerçevesi, 32 kbit/s, 48 kHz, mono, tamamı sıfır yan bilgi | evet |
| [ELF](/tr/elf/), çalıştırılabilir düzen | 132 | ELF64 başlığı, tek `PT_LOAD` program başlığı, `exit(42)` için 12 byte x86-64 kodu | hayır |
| [DDS](/tr/dds/) | 132 | `DDS ` ve 124 byte'lık başlık, 32 bitlik tek RGBA piksel | hayır |
| [MP4](/tr/mp4/) | 132 | `ftyp` kutusu ve yalnızca `mvhd` taşıyan bir `moov` kutusu (iz yok) | evet |
| [PDF](/tr/pdf/) | 298 | 1×1 puntoluk tek boş sayfa: katalog, sayfa ağacı, sayfa, xref tablosu, kapanış | evet |
| [PE / EXE](/tr/pe/) | 328 | DOS başlığı, `PE\0\0`, COFF başlığı, 16 boş veri dizinli PE32+ isteğe bağlı başlık, bölüm yok | hayır |
| [SQLite](/tr/sqlite/) | 512 | 512 byte'lık tek sayfa: 100 byte'lık başlık ve boş bir şema tablosu | evet |
| [tar](/tr/tar/) | 1.536 | boş `a` dosyası için tek başlık ve iki sıfır son bloğu | evet |

AIFF ve CAF siteye sonradan eklendi, bu yüzden tabloda yoklar. Yalnızca `COMM` bloğu taşıyan, sessiz bir [AIFF](/tr/aiff/) dosyası 38 byte tutar; FLAC'tan küçüktür. `data` bloğu boş bir [CAF](/tr/caf/) dosyası ise 68 byte'tır.

## Yöntem

Her dosyayı, byte'ları alan alan bir araya getiren bir betik yazdı: little-endian ve big-endian tamsayılar, doğru aralıklar üzerinden hesaplanmış CRC-32 değerleri ve PNG için standart bir Deflate kütüphanesinin ürettiği bir zlib akışı. Hiçbir örnek dosya kırpılmadı ya da düzenlenmedi. Ardından betik her dosyada üç kontrol çalıştırdı.

**1. Ayrıştırıcı kabul ediyor.** Dosya, bu sitenin `src/formats` dizinindeki `parse()` fonksiyonuna, yani byte haritalarını çizen koda verilir. Bir dosya şu koşulların hepsi sağlandığında geçerli sayılır:

```ts
const m = parse(bytes, 'en');
const format = FORMATS.find((f) => f.match(bytes));
const valid =
  format?.key === expectedKey &&                        // amaçlanan format olarak tanındı
  m.err === '' &&                                       // ayrıştırıcı erken durmadı
  m.short === undefined &&                              // hiçbir yapı dosyanın ötesine taşmıyor
  !m.fields.some((f) => f.bad || f.cut !== undefined);  // kötü değer yok, kesilmiş alan yok
```

`bad`, eşleşmeyen bir sağlamayı ya da sınırların dışındaki bir ofseti işaretler. `cut` ise dosya alanın içinde bittiği için ayrıştırıcının kesmek zorunda kaldığı bir alanı işaretler.

**2. Bir byte eksik.** Aynı kontrol, son byte'ı olmadan dosya üzerinde yeniden çalışır. Tablodaki "fark edildi", kısa dosyanın kontrolden geçemediği anlamına gelir.

**3. Mümkün olduğunda ikinci bir görüş.** Dosyalardan altısı, bu formatlar için kendi bağımsız okuyucuları olan Python'un standart kütüphanesiyle de açıldı:

| Dosya | Python modülü | Sonuç |
|---|---|---|
| gzip, 20 byte | `gzip.decompress` | boş bir byte dizisi |
| ZIP, 22 byte | `zipfile.ZipFile` | kayıt yok, `testzip()` hata raporlamıyor |
| tar, 1.536 byte | `tarfile.open` | tek üye, `a` |
| WAV, 44 byte | `wave.open` | 1 kanal, 8.000 Hz, 8 bit, 0 kare |
| SQLite, 512 byte | `sqlite3`, `PRAGMA integrity_check` | `ok`, 0 şema kaydı |
| PNG, 67 byte | `IDAT` verisi üzerinde `zlib.decompress` | `00 00`: bir filtre byte'ı ve bir gri piksel |

26 dosyanın tamamı 1. kontrolden, altısının tamamı 3. kontrolden geçti. Ölçüm bu sitenin 2026-12-11 tarihli koduyla yapıldı.

## "Geçerli" burada ne demek, ne demek değil

Dosyalar, okuduğumuz biçimiyle her formatın belirtimine uyacak şekilde yapıldı: gerekli yapılar mevcut, sağlamalar doğru, boyutlar tutarlı. İddia bu, ve göründüğünden daha dar.

- **Geçerli, kullanışlı demek değil.** Boş bir ZIP dosya taşımaz, FLAC dosyasında ses yoktur, MP4'ün izi yoktur, PE dosyasının ne bölümü ne de kodu vardır. Bunlar formatların tanımladığı en küçük dosyalardır, bir şey yapan en küçük dosyalar değil.
- **MP4 dosyasının izi yok.** ISO temel medya formatı `moov` içinde en az bir `trak` kutusu ister; dolayısıyla bu, belirtime tam uyan bir MP4 değil, bu sitenin ayrıştırıcısının kabul ettiği en küçük dosyadır.
- **Programları çalıştırmadık.** 132 byte'lık ELF, `exit(42)` çağıran bir Linux x86-64 programı düzeninde yazıldı; 328 byte'lık PE de Windows'un okuduğu başlıklara sahip. İkisi de çalıştırılmadı. Özellikle Windows bölümü olmayan bir PE görüntüsünü reddedebilir; PE'nin `SizeOfHeaders` alanı (512) da dosyanın kendisinden büyüktür.
- **Daha küçük dosyalar olabilir.** Bunlar yaptığımız en küçük dosyalar, kanıtlanmış alt sınırlar değil. Başlıkları üst üste bindirmek, çalıştırılabilir dosyaları küçültmek için bilinen bir numaradır: bir PE başlığı DOS başlığının içinde başlayabilir, ELF alanları byte paylaşabilir. Her alan tek başına okunabilsin diye her yapıyı ayrı tuttuk.
- **Tek ayrıştırıcı, tek görüş.** Asıl kontrol bu sitenin ayrıştırıcılarıdır. Bir ayrıştırıcının hoşgörülü olduğu yerde, kabul ettiği bir dosyayı daha katı bir okuyucu reddedebilir. Bir byte eksik testi bu hoşgörünün nerede olduğunu gösterir.

## Bir byte testinin gösterdikleri

26 dosyanın 19'unda son byte'ı silmek ayrıştırıcının bir sorun raporlamasına yol açtı: dosyanın sonunda kesilmiş bir alan, dosyanın ötesine uzanan bir yapı ya da artık tutmayan bir sağlama. 7'sinde açmadı:

- **WebAssembly (7 byte).** Sürüm alanı 3 byte'a kesilir ve ayrıştırıcı bu 3 byte'ı hata yerine eşlenmemiş bir bölge olarak gösterir.
- **7-Zip (31 byte).** Kesilmiş başlangıç başlığı imzadan sonra eşlenmemiş veri olarak gösterilir.
- **PE (327 byte).** Son 8 byte ayrılmış on altıncı veri dizinidir. 7'ye kesildiğinde dolgu olarak gösterilir ve ayrıştırıcının kontrol ettiği hiçbir şey onlara bağlı değildir.
- **ICO, DDS ve çalıştırılabilir ELF.** Son alan piksel verisi ya da koddur; ayrıştırıcı kısalmış alanı işaretlemeden gösterir.
- **OBJ.** Son karakteri olmadan yüz satırı `f 1 2` olur ve ayrıştırıcı bunu iki köşeli bir yüz olarak kabul eder.

Bunların hiçbiri formatlar hakkında bir iddia değil. Bu sitenin ayrıştırıcılarının kontrolü nerede bıraktığını gösteriyorlar; bulduğumuz gibi raporluyoruz.

## Formatlara tek tek notlar

**WebAssembly, 8 byte.** Binary format `00 61 73 6D` sihirli değeri ve 32 bitlik bir sürümle başlar; her bölüm isteğe bağlıdır. Bölümü olmayan bir modül geçerlidir ve hiçbir şey yapmaz.

**gzip, 20 byte.** `03 00` Deflate akışı, yalnızca blok sonu kodunu içeren, sabit Huffman kodlu tek bir son bloktur: üç başlık biti, yedi bitlik son kodu ve altı bit dolgu. Blok türlerini [sıkıştırma yazısı](/tr/blog/compression-inside-files/) anlatıyor.

**ZIP, 22 byte.** Kaydı olmayan bir arşiv yalnızca merkezi dizin sonu kaydından oluşur: `50 4B 05 06` ve 18 sıfır byte. Sonda duran kaydın neden okuyucunun ilk ihtiyaç duyduğu kayıt olduğunu [ZIP yazısı](/tr/blog/why-zip-is-read-from-the-end/) anlatıyor.

**GIF, 29 byte.** Genel ya da yerel renk tablosu zorunlu değildir. En küçük kod boyutu 2 olan LZW, tek bir piksel için üç adet 3 bitlik koda ihtiyaç duyar (temizle, piksel, bilgi sonu); bunlar `44 01` byte'larına sığar.

**PNG, 67 byte.** İmza (8), `IHDR` (25), 10 byte'lık bir zlib akışı taşıyan bir `IDAT` (22) ve `IEND` (12). Piksel verisi sıkıştırmadan önce iki byte'tır: filtre türü 0 ve bir gri değer. Blok düzenini [kapsayıcı formatlar yazısı](/tr/blog/container-formats-chunks-boxes-atoms/) anlatıyor.

**PDF, 298 byte.** Üç nesne (katalog, sayfalar, 1×1 puntoluk medya kutusuyla tek sayfa), tam byte ofsetleriyle bir çapraz başvuru tablosu, bir kapanış, `startxref` ve sonunda satır sonu olmayan `%%EOF`. Çapraz başvuru tablosu bu byte'ların 89'unu kaplar, çünkü tanım gereği her kayıt tam 20 byte'tır.

**SQLite, 512 byte.** 512, SQLite'ın izin verdiği en küçük sayfa boyutudur ve dosyanın tek bir sayfaya ihtiyacı vardır: 100 byte'lık başlık ve ardından şema için boş bir tablo B-ağacı yaprağı. Python'un `sqlite3` modülü sıfır byte'lık bir dosyayı da boş bir veritabanı olarak açar; ama boş bir dosyanın başlığı yoktur, dolayısıyla hiçbir araç onu byte'larından SQLite olarak tanıyamaz.

**tar, 1.536 byte.** 512 byte'lık tek bir başlık ve arşivin sonunu işaretleyen 512'şer byte'lık iki sıfır blok. Hiç kaydı olmayan bir arşiv yalnızca iki sıfır bloktan, yani 1.024 byte'tan oluşur ve Python'un `tarfile` modülü onu açar; ama `ustar` sihirli değeri taşımadığı için o da imzayla tanınamaz.

## İmzanın ötesinde gereken byte'lar

Her dosyayı imzasıyla karşılaştırmak, bir formatın dosya sayılmadan önce ne kadar yapı istediğini gösterir.

| Format | İmza | Minimal dosya | Gereken ek byte |
|---|---|---|---|
| WebAssembly | 4 | 8 | 4 |
| ZIP | 4 | 22 | 18 |
| GIF | 6 | 29 | 23 |
| FLAC | 4 | 42 | 38 |
| PNG | 8 | 67 | 59 |
| SQLite | 16 | 512 | 496 |
| tar | 257. ofsette 5 | 1.536 | 1.531 |

Sabit boyutlu birimleri olan formatlar (SQLite sayfaları, tar blokları) boş olsa bile bütün bir birimin bedelini öder. Blok tabanlı formatlar ise her zorunlu bloğun başlığını ve sağlamasını öder. İmzaların kendisini [dosya imzaları rehberi](/tr/blog/file-signatures-guide/) listeliyor.

## Dışarıda bıraktığımız formatlar

En küçük geçerli hâli, bağımsız olarak kontrol edemediğimiz kodlanmış bir yük ya da büyük bir zorunlu yapı gerektiren formatlar için dosya yapmadık: JPEG (Huffman kodlu tarama verisi), WebP (bir VP8 ya da VP8L bit akışı), Ogg ve Opus, AAC, X.509 sertifikaları (doğrulanması gereken bir imza), DOCX, XLSX, PPTX ve APK (zorunlu parçalar ve APK için bir imza bloğu) ile büyük sabit başlıkları olan disk, kurulum ve 3B formatları (ISO, DMG, MSI, AVI, Matroska, WebM, binary FBX, Blender, 3DS, Granny). Eksik bir satır, o formatı ölçmediğimiz anlamına gelir; küçük olamayacağı anlamına gelmez.

## Nasıl kaynak gösterilir

Yukarıdaki sayılar, burada anlatılan yöntemle bu sitenin 2026-12-11 tarihli ölçümüdür. Şöyle kaynak gösterebilirsiniz: File Anatomy, "En küçük geçerli dosyalar: 25 format için ölçüm", fileanatomy.com, 2026. Her dosya tablodaki tanımından yeniden yapılabilir ve aynı ayrıştırıcıyı tarayıcınızda çalıştıran bu sitenin ilgili format sayfasında açılarak kontrol edilebilir.

## Sık sorulan sorular

### Buradaki en küçük geçerli dosya hangisi?

8 byte'lık boş WebAssembly modülü: `00 61 73 6D 01 00 00 00`. Sağlama taşıyan formatlar arasında en küçüğü 20 byte'lık gzip dosyasıdır.

### Minimal bir tar arşivi neden bir ZIP'ten bu kadar büyük?

tar her şeyi 512 byte'lık bloklarda saklar: her kayıt için bir başlık bloğu ve sonda iki sıfır blok. ZIP'in kayıtları değişken uzunlukludur ve boş bir ZIP yalnızca 22 byte'lık son kayıttan ibarettir.

### Boş bir dosya geçerli bir dosya mıdır?

SQLite için bir anlamda evet: SQLite sıfır byte'lık bir dosyayı boş bir veritabanı olarak açar. Ama boş bir dosyanın imzası yoktur, dolayısıyla hangi format olması gerektiğini hiçbir şey söyleyemez. Buradaki diğer formatların çoğu için boş dosya geçersizdir.

### Bu dosyalar gerçek uygulamalarda çalışır mı?

Altısını Python'un standart kütüphane okuyucularıyla kontrol ettik ve altısı da açıldı. Diğerlerini başka uygulamalarda açmadık ve iki çalıştırılabilir dosyayı çalıştırmadık; bu yüzden onlar hakkında bu sitenin ayrıştırıcılarının ötesinde bir iddiada bulunmuyoruz.
