---
title: Dosya imzaları listesi: dosya türüne göre sihirli byte'lar
description: PNG, PDF, ZIP (50 4B 03 04), EXE (4D 5A), JPEG, gzip ve daha fazlası için hex, ASCII ve ofsetiyle dosya imzası tablosu; gerçek dosyalardan okundu.
date: 2026-12-11
updated: 2026-12-28
tags: dosya imzaları, sihirli byte'lar, dosya türü tespiti, hex
formats: png, pdf, zip, elf, pe, macho, class, wasm, tar, iso
---

Dosya imzası, sabit bir ofsette duran ve bir dosya formatını adlandıran sabit bir byte dizisidir. Programlar dosya adına güvenmek yerine bu byte'ları okur: 0. ofsette `89 50 4E 47 0D 0A 1A 0A` PNG demektir, `7F 45 4C 46` ELF demektir, 257. ofsette `75 73 74 61 72` (`ustar`) ise tar demektir. İmzaların çoğu dosyanın en başında durur, bazıları daha derindedir, bazıları da yalnızca bir kapsayıcıyı adlandırır; bu yüzden dikkatli bir okuyucu karar vermeden önce ikinci bir alana da bakar. Bu rehber her durumu bu sitedeki örnek dosyalardan alınmış byte'larla anlatıyor.

Daha kısa bir giriş için [Sihirli sayılar: dosya kendini nasıl tanıtır](/tr/blog/magic-numbers/) yazısına bakabilirsiniz. Her byte dizisi için ayrı bir sayfa içeren tam liste ise [imza sözlüğünde](/tr/magic/).

## Dosya imzası tablosu

Her satır bir örnek dosyadan `xxd` ile okundu. Hex sözlük sayfasına, format adı byte haritasına bağlanır.

| Format | Hex | ASCII | Ofset |
|---|---|---|---|
| [PNG](/tr/png/) | [`89 50 4E 47 0D 0A 1A 0A`](/tr/magic/89-50-4e-47/) | `.PNG....` | 0 |
| [JPEG](/tr/jpeg/) | [`FF D8 FF E0`](/tr/magic/ff-d8-ff/) | | 0 |
| [GIF](/tr/gif/) | [`47 49 46 38 39 61`](/tr/magic/47-49-46-38/) | `GIF89a` | 0 |
| [PDF](/tr/pdf/) | [`25 50 44 46 2D`](/tr/magic/25-50-44-46/) | `%PDF-` | 0 |
| [ZIP](/tr/zip/), [DOCX](/tr/docx/), [XLSX](/tr/xlsx/), [APK](/tr/apk/), JAR | [`50 4B 03 04`](/tr/magic/50-4b-03-04/) | `PK..` | 0 |
| [gzip](/tr/gzip/) | [`1F 8B 08`](/tr/magic/1f-8b/) | | 0 |
| [7-Zip](/tr/sevenzip/) | [`37 7A BC AF 27 1C`](/tr/magic/37-7a-bc-af/) | `7z..'.` | 0 |
| [RAR 5](/tr/rar/) | [`52 61 72 21 1A 07 01 00`](/tr/magic/52-61-72-21/) | `Rar!....` | 0 |
| [tar](/tr/tar/) | [`75 73 74 61 72`](/tr/magic/75-73-74-61/) | `ustar` | 257 |
| [ISO 9660](/tr/iso/) | [`43 44 30 30 31`](/tr/magic/43-44-30-30/) | `CD001` | 32769 |
| [UDF](/tr/udf/) | [`42 45 41 30 31`](/tr/magic/42-45-41-30/) | `BEA01` | 32769 |
| [ELF](/tr/elf/) | [`7F 45 4C 46`](/tr/magic/7f-45-4c-46/) | `.ELF` | 0 |
| [PE / EXE / DLL](/tr/pe/) | [`4D 5A`](/tr/magic/4d-5a/) | `MZ` | 0 |
| [Mach-O, 64 bit](/tr/macho/) | [`CF FA ED FE`](/tr/magic/cf-fa-ed-fe/) | | 0 |
| [Java class](/tr/class/) | [`CA FE BA BE`](/tr/magic/ca-fe-ba-be/) | | 0 |
| [WebAssembly](/tr/wasm/) | [`00 61 73 6D`](/tr/magic/00-61-73-6d/) | `.asm` | 0 |
| [SQLite](/tr/sqlite/) | [`53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00`](/tr/magic/53-51-4c-69/) | `SQLite format 3.` | 0 |
| [Parquet](/tr/parquet/) | [`50 41 52 31`](/tr/magic/50-41-52-31/) | `PAR1` | 0 ve sondan 4 byte önce |
| [GGUF](/tr/gguf/) | [`47 47 55 46`](/tr/magic/47-47-55-46/) | `GGUF` | 0 |
| [PCAP](/tr/pcap/), little-endian | [`D4 C3 B2 A1`](/tr/magic/d4-c3-b2-a1/) | | 0 |
| [WAV](/tr/wav/), [AVI](/tr/avi/), [WebP](/tr/webp/) | [`52 49 46 46`](/tr/magic/52-49-46-46/) | `RIFF` | 0 |
| [RF64](/tr/rf64/), 4 GiB'ı aşan WAV | [`52 46 36 34`](/tr/magic/52-46-36-34/) | `RF64` | 0 |
| [AIFF](/tr/aiff/) | [`46 4F 52 4D`](/tr/magic/46-4f-52-4d/) | `FORM` | 0 |
| [CAF](/tr/caf/) | [`63 61 66 66`](/tr/magic/63-61-66-66/) | `caff` | 0 |
| [MP4](/tr/mp4/), [MOV](/tr/mov/), [AVIF](/tr/avif/), [HEIC](/tr/heic/) | [`66 74 79 70`](/tr/magic/66-74-79-70/) | `ftyp` | 4 |
| ID3 etiketli [MP3](/tr/mp3/) | [`49 44 33`](/tr/magic/49-44-33/) | `ID3` | 0 |
| [FLAC](/tr/flac/) | [`66 4C 61 43`](/tr/magic/66-4c-61-43/) | `fLaC` | 0 |
| [Ogg](/tr/ogg/) | [`4F 67 67 53`](/tr/magic/4f-67-67-53/) | `OggS` | 0 |
| [Matroska](/tr/mkv/) / WebM | [`1A 45 DF A3`](/tr/magic/1a-45-df-a3/) | | 0 |
| [BMP](/tr/bmp/) | [`42 4D`](/tr/magic/42-4d/) | `BM` | 0 |
| [TIFF](/tr/tiff/), little-endian | [`49 49 2A 00`](/tr/magic/49-49-2a-00/) | `II*.` | 0 |
| [PSD](/tr/psd/) | [`38 42 50 53`](/tr/magic/38-42-50-53/) | `8BPS` | 0 |
| [MSI](/tr/msi/), eski Office dosyaları | [`D0 CF 11 E0 A1 B1 1A E1`](/tr/magic/d0-cf-11-e0/) | | 0 |
| [Debian paketi](/tr/deb/) | [`21 3C 61 72 63 68 3E 0A`](/tr/magic/21-3c-61-72/) | `!<arch>.` | 0 |
| [DMG](/tr/dmg/) | [`6B 6F 6C 79`](/tr/magic/6b-6f-6c-79/) | `koly` | sondan 512 byte önce |

## İmza tam olarak nedir

Bir imzanın iki parçası vardır: byte'lar ve bu byte'ların bulunması gereken ofset. Okuyucu bunları düz bir karşılaştırmayla kontrol eder. Hiçbir şey çözülmez, sağlama hesaplanmaz, test birkaç byte okumaya mal olur. Dosya yöneticilerinin, tarayıcıların ve yükleme filtrelerinin her dosyada bu kontrolü yapabilmesinin sebebi budur.

İyi bir imzayı üç özellik belirler:

- **Uzunluk.** PNG'ninki gibi sekiz byte, ilgisiz bir dosyanın 0. ofsetinde neredeyse hiç tesadüfen çıkmaz. `MZ` gibi iki byte ise her yerde çıkar.
- **Sabit ofset.** En ucuz bakılacak yer 0. ofsettir. 32769. ofsetteki bir imza için dosyanın en az o kadar uzun olması ve okuyucunun oraya atlaması gerekir.
- **Ardından kontrol edilebilir bir şey.** Bir sürüm numarası, bir başlık uzunluğu ya da ikinci bir tanımlayıcı, okuyucunun tahminini doğrulamasını sağlar.

İmzalara sihirli sayı (magic number) ya da sihirli byte'lar da denir. Hepsi aynı şeyi anlatır. Aşağıda geçen diğer terimler bu sitenin [kavram sözlüğünde](/tr/glossary/) toplanmıştır.

## Kendi byte'larınızla deneyin

Hex olarak birkaç byte yazın ya da bir dosya seçin. Kontrol, bu sitenin byte haritalarında kullandığı eşleyicilerle tarayıcınızda çalışır; dosya hiçbir yere yüklenmez.

<div class="demo">
  <div class="dr">
    <input type="text" value="7F 45 4C 46 02 01 01 00" aria-label="Hex olarak byte'lar" cw-on-input="magic#typed" cw-on-focusin="magic#typed">
    <input type="file" aria-label="Dosya seçin" cw-on-change="magic#file">
  </div>
  <output>Hangi formata ait olduklarını görmek için byte'ları değiştirin ya da bir dosya seçin.</output>
</div>

İmza olmayan byte dizileri için, örneğin `DE AD BE EF` dolgu değerleri ya da UTF-8 byte sırası işareti için, [desen aracı](/tr/pattern/) yapıştırdığınız hex'i tanır.

## 0. ofsetteki imzalar

Yukarıdaki tablodaki imzaların çoğu, okuyucunun ilk baktığı yer olan 0. ofsette durur.

### Bilerek okunabilir

Bunların çoğu ASCII olarak bir şey yazar: `%PDF-`, `PK` (ZIP'i tasarlayan Phil Katz'ın baş harfleri), `fLaC`, `OggS`, `Rar!`. Hex dökümüne bakan biri dosyayı tabloya bakmadan tanır. PNG imzası bir adım daha ileri gider: ilk byte'ının en yüksek biti 1'dir, devamında bir Windows satır sonu, bir Ctrl-Z ve bir Unix satır sonu bulunur. Sekizinci biti silen ya da satır sonlarını değiştiren bir aktarım, tek bir görüntü byte'ı okunmadan imzayı bozar. Her byte'ın görevi [PNG imzası sayfasında](/tr/magic/89-50-4e-47/) anlatılıyor.

### İmzanın hemen ardından gelen sürüm

Birçok format sihirli byte'ların hemen arkasına bir sürüm numarası koyar ve okuyucu ikisini birden kontrol eder:

```
PDF    00000000: 2550 4446 2d31 2e37 0a25 e2e3 cfd3 0a31  %PDF-1.7.%.....1
class  00000000: cafe babe 0000 003d 0042 0a00 0200 0307  .......=.B......
wasm   00000000: 0061 736d 0100 0000 010e 0360 027f 7f01  .asm.......`....
7z     00000000: 377a bcaf 271c 0004 ee25 7dc5 3200 0000  7z..'....%}.2...
```

- PDF başlığı sürüm 1.7 diyor. İkinci satır, yani `%` ve ardından 0x7F'nin üzerindeki dört byte (0x0A ofsetinde `E2 E3 CF D3`), aktarım araçlarına dosyanın binary olduğunu söyler.
- Class dosyasında alt sürüm 0, ana sürüm `0x003D`, yani 61'dir. Bu, Java 17'nin class dosyası sürümüdür.
- WebAssembly modülü 4. ofsette 32 bitlik [little-endian](/tr/glossary/endianness/) bir sayı olarak sürüm 1'i taşır.
- 7-Zip arşivi 6. ofsetteki iki byte'ta format sürümünü 0.4 olarak verir, ardından sonraki 20 byte'ın CRC-32 değeri gelir.

Sürüm alanı mümkün olan en ucuz ikinci kontroldür. `CA FE BA BE` ile başlayan ama anlamsız bir sürüm taşıyan bir dosya büyük olasılıkla class dosyası değildir; bunun neden önemli olduğu aşağıda.

## 0. ofsette olmayan imzalar

Bazı formatlar, başta bir imza beklenmeyen bir dönemde tasarlandı ya da dosyanın başını başka bir iş için ayırır.

**tar.** Bir tar arşivi 100 byte'lık bir dosya adıyla başlar. `ustar` sihirli değeri ilk başlığın içinde, 257. (0x101) ofsettedir. Örnekte arkasından `00` ve sürüm `30 30` gelir:

```
00000100: 0075 7374 6172 0030 3061 6e61 746f 6d79  .ustar.00anatomy
```

**ISO 9660.** Bir disk görüntüsünün ilk 32.768 byte'ı içeriğini standardın tanımlamadığı sistem alanıdır. Birincil cilt tanımlayıcısı 0x8000'de `01` tür byte'ıyla başlar ve `CD001` 32769. ofsette gelir (orada `BEA01` varsa UDF'dir):

```
00008000: 0143 4430 3031 0100 4150 504c 4520 494e  .CD001..APPLE IN
```

**MP4, MOV, AVIF ve HEIC.** ISO temel medya dosyasının ilk kutusu genellikle `ftyp`'tir. Önce dört byte'lık boyutu geldiği için `66 74 79 70` türü 4. ofsette durur. Örnek MP4 dosyası `00 00 00 20 66 74 79 70` ile açılır.

**PE.** 0. ofsetteki `MZ` yalnızca "DOS çalıştırılabilir başlığı" der. Asıl imza olan `PE\0\0`, 0x3C ofsetindeki 32 bitlik alanın gösterdiği yerdedir. [hello.exe](/tr/pe/) dosyasında bu alan `B0 00 00 00`'dır ve 0xB0'daki byte'lar `50 45 00 00`'dır. Bu işaretçinin devamını [PE, ELF ve Mach-O karşılaştırması](/tr/blog/pe-elf-macho-compared/) izliyor.

## Dosyanın sonundaki imzalar

Bazı formatlar son byte'larından bulunur. "No magic bytes found at end of file" (dosyanın sonunda sihirli byte bulunamadı) diyen bir araç böyle bir son yapıyı aradı ve bulamadı. Olağan sebep kesik bir dosyadır: yarıda kalmış bir indirme, dolu bir disk ya da carving ile kısa kesilmiş bir dosya.

**ZIP.** Okuyucu merkezi dizin sonu kaydını, `50 4B 05 06`, geriye doğru tarayarak bulur, çünkü ardından 65.535 byte'a kadar bir yorum gelebilir. sample.zip'te kayıt sondan 22 byte önce, 0xED'de başlar:

```
000000e3: 2f72 6561 646d 652e 6d64 504b 0506 0000  /readme.mdPK....
000000f3: 0000 0200 0200 7400 0000 7900 0000 0000  ......t...y.....
```

Kayıt 2 girdi sayar ve 121 (0x79) ofsetindeki 116 byte'lık (0x74) merkezi dizini gösterir. Boş bir arşiv yalnızca bu kayıttan oluşur; `50 4B 05 06`'nın [kendi desen sayfası](/tr/pattern/zip-end-of-central-directory/) vardır.

**PDF.** Okuyucu son satırlardan başlar: `startxref`, yani çapraz başvuru tablosunun ofseti, ardından `%%EOF`. sample.pdf'te ofset 587'dir ve oradaki byte'lar `xref` yazar:

```
00000326: 7478 7265 660a 3538 370a 2525 454f 460a  txref.587.%%EOF.
```

**Parquet.** Bir [Parquet dosyasının](/tr/blog/inside-a-parquet-file/) iki ucunda da `PAR1` bulunur. Sondakinin önündeki 4 byte alt bilginin uzunluğudur; yani okuyucu burada da sondan başlar.

**TGA ve DMG.** TGA 2.0 dosyası 26 byte'lık bir altbilgiyle biter: 4'er byte'lık iki ofset, `TRUEVISION-XFILE`, bir nokta ve bir sıfır byte'ı. Altbilgisi olmayan bir TGA da geçerlidir, çünkü 1. sürümde altbilgi yoktu. DMG, `koly` son kaydını sondan 512 byte önce tutar.

Başka formatlar sabit bir yapıyla kapanır: PNG IEND bloğuyla (son 8 byte'ı `49 45 4E 44 AE 42 60 82`), JPEG `FF D9` ile, gzip bir CRC-32 ve sıkıştırılmamış boyutla. Kesik bir dosya imzasını korur, bu yapıları kaybeder.

## Önce kapsayıcı, sonra içindeki

Bir imza çoğu zaman içindeki şeyi değil kutuyu adlandırır. Dikkatli bir okuyucu bu durumda ikinci bir alana bakar.

- **ZIP.** DOCX, XLSX, PPTX, APK, JAR ve EPUB dosyalarının hepsi `50 4B 03 04` ile başlar. Onları içerideki kayıt adları ayırır: Word için `word/document.xml`, Android uygulaması için `AndroidManifest.xml`. Bu adların neden dosyanın sonundan okunduğunu [ZIP yazısı](/tr/blog/why-zip-is-read-from-the-end/) anlatıyor.
- **RIFF.** `RIFF` WAV, WebP ve AVI dosyalarını açar. Kararı 8. ofsetteki form türü verir: [tone.wav](/tr/wav/) içinde `WAVE`, [sample.webp](/tr/webp/) içinde `WEBP`, [sample.avi](/tr/avi/) içinde sonunda boşluk olan `AVI `.
- **EBML.** Matroska ve WebM `1A 45 DF A3`'ü paylaşır. Hangisi olduğunu başlıktaki DocType öğesi söyler. [sample.mkv](/tr/mkv/) dosyasında `matroska` dizesi 0x18 ofsetindedir.
- **ISO temel medya.** `ftyp`'in hemen ardından gelen ana marka aileyi ayırır: MP4 örneğinde `isom`, QuickTime örneğinde `qt  `, AVIF örneğinde `avif`, HEIC örneğinde `heic`; hepsi 8. ofsette.

Bu kutuların ve blokların iç içe nasıl yerleştiğini [kapsayıcı formatlar yazısı](/tr/blog/container-formats-chunks-boxes-atoms/) gösteriyor.

## 50 4B 03 04 14 00 ne demek

`50 4B 03 04` bir ZIP yerel dosya başlığını başlatır; ardından gelen `14 00` ise açmak için gereken sürümdür: 0x0014 = 20, yani ZIP 2.0, Deflate ve klasörler için en düşük sürüm:

```
zip   00000000: 504b 0304 1400 0000 0000 0060 8a5d b31d  PK.........`.]..
docx  00000000: 504b 0304 1400 0000 0800 0000 215c 98d3  PK..........!\..
apk   00000000: 504b 0304 0000 0000 0800 0000 2100 12a0  PK..........!...
```

- **4. ofset, gereken sürüm.** `0A 00` (1.0) sıkıştırılmamış girdilerde yaygındır, `2D 00` (4.5) ZIP64'ü gösterir. APK örneğinde `00 00` var; yani yalnızca ilk dört byte sabittir.
- **6. ofset, bayraklar.** Burada `00 00`. Bit 0 şifrelemeyi, bit 3 verinin ardından gelen bir veri tanımlayıcısını, bit 11 UTF-8 adı işaretler.
- **8. ofset, yöntem.** `00 00` sıkıştırmasız saklama (ZIP örneği), `08 00` Deflate'tir (DOCX, APK).
- **30. ofset, dosya adı.** `hello.txt`, `[Content_Types].xml` ve `AndroidManifest.xml`; uzunlukları 26. ofsettedir.

DOCX, XLSX, APK ve JAR kendi sihirli byte'ları olmayan ZIP arşivleridir; kayıt adlarının nasıl karar verdiğini [Office ve APK yazısı](/tr/blog/office-files-and-apks-are-zip-packages/) gösteriyor.

## Çakışmalar ve kısa imzalar

Kısa imzalar çakışır. Üç durum sürekli karşımıza çıkar.

**`CA FE BA BE`.** Java class dosyaları da Mach-O evrensel ("fat") binary'leri de bu byte'larla başlar. Ardından gelen byte'lar farklıdır: class dosyasında orada sürüm (en az 45) bulunur, fat binary'de ise içerdiği mimari sayısı, yani 2 gibi küçük bir sayı. Bu sitenin class eşleyicisi tam da bu yüzden 6. ofsetteki 16 bitlik değerin 45 ya da daha büyük olduğunu kontrol eder. Bu değerin karşımıza çıktığı diğer yerler [CAFEBABE desen sayfasında](/tr/pattern/cafebabe/).

**`4D 5A`.** İki byte, sıkıştırılmış verinin içi de dahil pek çok yerde eşleşir. Bu site başka dosyaların içinde gömülü program ararken yalnızca 0x3C'deki işaretçisi gerçek bir `PE\0\0` başlığına götüren `MZ`'yi kabul eder.

**`FF D8 FF`.** Başka verinin içinde üç byte yetmez. Aynı arama bir JPEG adayını ancak dördüncü byte makul bir ilk segment başlatıyorsa kabul eder: bir APPn işaretçisi (`E0`–`EF`), bir niceleme ya da Huffman tablosu, bir çerçeve başlığı ya da bir yorum.

Bazı formatların kullanılabilir bir imzası hiç yoktur. BMP `BM` ile başlar, MP3 çerçeveleri 11 biti 1 olan bir eşitleme deseniyle başlar, TGA dosyasının isteğe bağlı alt bilgisi yoksa sihirli sayısı da yoktur, Wavefront OBJ ise düz metindir. Binary bir [STL dosyası](/tr/blog/inside-an-stl-file/) 80 byte'lık serbest metinle, bir [safetensors dosyası](/tr/blog/inside-gguf-and-safetensors-files/) ise başlığının uzunluğuyla başlar. Bu site bu formatlarda başlık alanlarının makul değerler taşıdığını kontrol eder ve onları başka dosyaların içinde aramaz; sıkıştırılmış verinin içinde tesadüfen ortaya çıkarlar.

## İmzaların içindeki byte sırası

İmza bir byte dizisidir ama bazı imzalar belirli bir [byte sırasıyla](/tr/glossary/endianness/) yazılmış sayılardır. 64 bit Mach-O sihirli değeri `0xFEEDFACF` sayısıdır. x86-64 ve ARM64'teki gibi little-endian yazıldığında `CF FA ED FE` olarak görünür. Big-endian bir Mach-O dosyası `FE ED FA CF` ile başlardı. Class dosyasındaki `00 3D` sürümü big-endian'dır, çünkü JVM formatı baştan sona ağ byte sırasını kullanır.

TIFF, dolayısıyla JPEG ve HEIC fotoğraflarının içindeki Exif bloğu, byte sırasını imzanın kendisine koyar: little-endian için `49 49` (`II`), big-endian için `4D 4D` (`MM`), ardından 42 sayısı. [JPEG örneğinde](/tr/jpeg/) 0x1E ofsetindeki Exif bloğu `4D 4D 00 2A` okunur: önce big-endian işareti, sonra big-endian yazılmış 42.

## Metin dosyaları ve byte sırası işaretleri

Düz metin formatlarının imzası yoktur. CSV, JSON, Markdown ve kaynak kodu, karakterlerinin neye benzediğine bakılarak tanınır; bu bir tahmindir. Bir metin dosyası byte sırası işaretiyle (BOM) başlayabilir:

| Byte'lar | Anlamı |
|---|---|
| `EF BB BF` | UTF-8 byte sırası işareti |
| `FF FE` | UTF-16, little-endian |
| `FE FF` | UTF-16, big-endian |

UTF-8 işareti byte sırası bilgisi taşımaz, çünkü UTF-8'in byte sırası yoktur. Yalnızca "bu metin UTF-8'dir" der. Windows araçlarının yazdığı dosyalarda sık görülür ve saf kontrolleri bozar: `EF BB BF` ile başlayan bir JSON dosyası `{` ile başlamaz. Bu sitenin glTF eşleyicisi açılış süslü parantezini aramadan önce baştaki işareti atar. Ayrıntılar [UTF-8 BOM sayfasında](/tr/pattern/utf-8-bom/).

Yapısı olan metin tabanlı formatlar bunun yerine yapısal kontrollerden geçer. Bu site SVG'yi, önünde yalnızca isteğe bağlı bir byte sırası işareti, XML bildirimi, yorumlar, bir doctype ve boşluklar bulunan bir `<svg` kök öğesi ilk sırada geldiğinde tanır. OBJ'yi ise yalnızca ilk 4 KiB'taki boş olmayan her satır bilinen bir OBJ anahtar sözcüğüyle başlıyor ve en az bir satır bir köşe tanımlıyorsa tanır.

## Bir imzayı kendiniz nasıl kontrol edersiniz

macOS ve Linux'ta `xxd` bir dosyanın ilk byte'larını yazdırır:

```bash
xxd -l 16 foto.png
xxd -s 257 -l 8 arsiv.tar       # 257. ofsetteki tar imzası
xxd -s 32769 -l 5 disk.iso      # 32769. ofsetteki CD001
```

Windows PowerShell'de `Format-Hex` aynı işi görür:

```bash
Format-Hex -Path .\foto.png -Count 16
```

Byte'ları yukarıdaki tabloyla karşılaştırın ya da dosyayı bu sitede açın: byte haritası imza alanını renklendirip adlandırır ve hiçbir şey tarayıcınızdan çıkmaz.

## Bir imzanın kanıtlamadığı şeyler

Eşleşen bir imza, dosyanın bir format olduğunu iddia ettiğini söyler. Dosyanın geri kalanının geçerli olduğunu da, dosyanın yalnızca o format olduğunu da kanıtlamaz. Bir PNG, son bloğundan sonra bir ZIP arşivi taşıyıp yine de PNG imzasıyla eşleşebilir. [Dosya adli analizi yazısı](/tr/blog/file-forensics-overlays-polyglots-carving/) böyle bir dosya üretiyor ve bir ayrıştırıcının bunu nasıl fark ettiğini gösteriyor. Bir dosya eşleşip yine de bozuk olabilir: [en küçük geçerli dosyalar ölçümümüz](/tr/blog/smallest-valid-files/), bir ayrıştırıcının kabul etmesi için her formatın imzasının ötesinde kaç byte'a ihtiyaç duyduğunu gösteriyor.

## Sık sorulan sorular

### Sihirli sayı ile dosya imzası aynı şey mi?

Evet. "Sihirli sayı", "sihirli byte'lar" ve "dosya imzası", bir formatı adlandıran sabit ofsetteki sabit byte'ların hepsi için kullanılır. Bazıları "sihirli sayı"yı yalnızca `0xFEEDFACF` gibi sayısal değerler, "imza"yı ise `%PDF-` gibi metinler için kullanır; ancak araçlar ve belirtimler terimleri karıştırır.

### DOCX ve APK dosyalarının imzası neden ZIP ile aynı?

Çünkü bunlar ZIP arşividir. Format, arşivin hangi kayıtları içermesi gerektiğini tanımlar ve okuyucular türleri ayırmak için bu kayıt adlarına bakar. `50 4B 03 04` imzası yalnızca "ZIP yerel dosya başlığı" der.

### Bir dosyanın imzası hiç olmayabilir mi?

Evet. CSV, JSON ve Markdown gibi düz metin formatlarının imzası yoktur. BMP, TGA ve MP3'ün imzaları ise güvenilemeyecek kadar kısa ya da isteğe bağlıdır. Araçlar bu durumda başlık alanlarının makul değerler taşıdığını kontrol eder ya da karakterlerden tahmin yürütür.

### tar imzası nerede?

İlk 512 byte'lık başlığın içinde, 257. ofsette: `75 73 74 61 72` (`ustar`). POSIX arşivlerinde ardından `00 30 30`, eski GNU arşivlerinde iki boşluk ve bir NUL gelir.

### Dosya uzantısını değiştirmek türünü değiştirir mi?

Hayır. Byte'lar aynı kalır, dolayısıyla imzayı okuyan her program özgün formatı görmeye devam eder. Yalnızca dosya adına güvenen programlar yanılır.
