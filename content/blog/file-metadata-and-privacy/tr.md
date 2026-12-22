---
title: Dosya meta verisi ve gizlilik: dosyalar sizi nasıl anlatır
description: Adlar, tarihler, yazılımlar, cihazlar ve silinmiş veri dosyanın içeriğinin yanında saklanır: JPEG, PNG, PDF, DOCX, ZIP, tar ve gzip'te nerede durdukları.
date: 2026-12-11
updated: 2026-12-22
tags: meta veri, gizlilik, exif, xmp, belge özellikleri, adli analiz
formats: jpeg, heic, png, webp, wav, rf64, aiff, caf, pdf, docx, zip, gzip, tar, sevenzip, iso, gltf, sqlite, pe, macho
---

Neredeyse her dosya formatında içeriği taşımak yerine dosyayı tanımlayan alanlar bulunur: onu kimin yaptığı, ne zaman, hangi yazılımla, hangi cihazda ve bazen nerede. Bir dosya gönderdiğinizde bu alanları da gönderirsiniz. Bir fotoğraf Exif bloğunda kamera modelini ve GPS konumunu, bir Word belgesi `docProps/core.xml` içinde yazarın adını, bir tar arşivi onu paketleyen kişinin kullanıcı adını, bir çalıştırılabilir dosya da onu derleyen derleyicinin sürümünü taşıyabilir. Resme baktığınızda ya da metni okuduğunuzda bunların hiçbiri görünmez. Bu yazı bu alanların bu sitedeki örnek dosyalarda byte byte nerede durduğunu ve bir dosyayı paylaşmadan önce nasıl kontrol edeceğinizi gösteriyor.

## Meta veri nerede yaşar: bir harita

Her satır bu sitedeki bir örnek dosyada bulunan bir alandır; ofseti ve saklandığı hâliyle değeri verilmiştir.

| Format | Alan | Örnekteki ofset | Örnekteki değer |
|---|---|---|---|
| [JPEG](/tr/jpeg/) | Exif `Make` (etiket `0x010F`) | 0x50 | `File Anatomy` |
| JPEG | Exif `Software` (etiket `0x0131`) | 0x48 | `PIL` |
| JPEG | yorum segmenti (`FF FE`) | 0x62 | `File Anatomy sample` |
| [HEIC](/tr/heic/) | Exif `Make`, GPS konumu | 0x70C, 0x7BA | `Example Phones`, 12° 34' 56" K 65° 43' 21" D (uydurma) |
| [PNG](/tr/png/) | `tEXt` bloğu, anahtar sözcük `Comment` | 0x29 | `binary atlas sample` |
| [WebP](/tr/webp/) | `XMP ` bloğu | 0x7A | 114 byte'lık bir XMP paketi |
| [WAV](/tr/wav/) | `LIST`/`INFO`, `INAM` ve `ISFT` | 0x38, 0x52 | `File Anatomy tone`, `mkwav.py` |
| [RF64](/tr/rf64/) | `bext` kaynağı, tarihi, kodlama geçmişi | 0x138, 0x178, 0x292 | `File Anatomy`, `2026-12-22`, `A=PCM,F=8000,…` (uydurma) |
| [AIFF](/tr/aiff/) | `NAME`, bir `COMT` yorumunun zamanı | 0x2E, 0x92 | `File Anatomy tone`, 2026-01-01 00:00:00 |
| [CAF](/tr/caf/) | `info` metinleri `title` ve `comments` | 0x62, 0x7D | `File Anatomy tone`, `440 Hz sine` |
| [gzip](/tr/gzip/) | özgün dosya adı, değiştirilme zamanı | 0x14, 0x04 | `anatomy.txt`, 2025-12-10 00:00:00 UTC |
| [ZIP](/tr/zip/) | kayıt başına DOS tarihi ve saati | 0x0A | 2026-12-10 12:00:00 |
| [tar](/tr/tar/) | kullanıcı adı, grup adı, UID, GID | 0x109, 0x129, 0x6C, 0x74 | `anatomy`, `anatomy`, 1000, 1000 |
| [7-Zip](/tr/sevenzip/) | değiştirilme zamanları | 0xC0 | 2025-12-31 21:00:00 UTC |
| [ISO 9660](/tr/iso/) | sistem tanımlayıcısı, kayıt zamanı | 0x8008, 0x80AE | `APPLE INC., TYPE: 0002`, 2026-12-10 23:49:29 |
| [PDF](/tr/pdf/) | belge bilgi sözlüğü | 0x212 | `/Title (Sample) /Producer (fileanatomy.com)` |
| [DOCX](/tr/docx/) | `docProps/meta.xml` | ZIP içinde | `CocoaOOXMLWriter/2685.3` |
| [glTF](/tr/gltf/) | `asset.generator` | 0x15 | `Khronos glTF Blender I/O v5.2.40` |
| [PE](/tr/pe/) | COFF `TimeDateStamp`, Rich başlığı | 0xB8, 0x80 | 2023-11-14 22:13:20 UTC, Visual Studio 2019 16.11 araçları |
| [Mach-O](/tr/macho/) | `LC_UUID`, `LC_BUILD_VERSION` | 0x298, 0x2B0 | bir derleme UUID'si, SDK 26.5, ld 1230.1.0 |

Örnekler bu site için üretildiğinden değerleri zararsızdır. Kendi dosyalarınızdaki aynı alanlar ise adınızı, bilgisayarınızı ve saatinizi taşır.

## Fotoğraflar: Exif, XMP ve yorumlar

Kameralardan ve telefonlardan gelen JPEG fotoğraflar bir APP1 segmentinde Exif bloğu taşır. Exif, JPEG'in içinde küçük bir TIFF dosyasıdır: bir byte sırası işareti, 42 sayısı ve ilk görüntü dosya dizinine (IFD) bir ofset. IFD, her biri bir etiket, bir tür, bir sayı ve bir değer ya da o değere bir ofset taşıyan 12 byte'lık kayıtlardan oluşan bir listedir.

```
00000010: 0048 0000 ffe1 0048 4578 6966 0000 4d4d  .H.....HExif..MM
00000020: 002a 0000 0008 0003 010f 0002 0000 000d  .*..............
00000030: 0000 0032 0112 0003 0000 0001 0001 0000  ...2............
00000040: 0131 0002 0000 0004 5049 4c00 0000 0000  .1......PIL.....
00000050: 4669 6c65 2041 6e61 746f 6d79 0000 fffe  File Anatomy....
```

[JPEG örneğinde](/tr/jpeg/) 0x14'te 72 byte uzunluğunda `FF E1`, ardından `Exif\0\0`, ardından `4D 4D 00 2A` (big-endian TIFF) gelir. 0x26'daki IFD0 üç kayıt tutar. İlki olan `01 0F` etiketi (Make), tür 2 (ASCII), sayı 13, TIFF bloğu içinde 0x32 ofsetini gösterir; bu dosyada 0x50'dir ve orada `File Anatomy` saklıdır. `01 12` etiketi Orientation'dır, değeri 1. `01 31` etiketi Software'dir: kaydın içine sığacak kadar kısa olan `PIL`.

[HEIC](/tr/heic/) fotoğrafı aynı TIFF bloğunu `Exif` türünde bir öğede saklar; [HEIC yazısı](/tr/blog/inside-a-heic-photo/) içindeki GPS konumunu buluyor.

Gerçek bir telefon fotoğrafında çok daha fazla kayıt bulunur. Gizlilik açısından en önemlileri:

| Etiket | Ad | Ne ortaya çıkarır |
|---|---|---|
| `0x010F`, `0x0110` | Make, Model | cihaz |
| `0x0131` | Software | uygulama ya da yazılım sürümü |
| `0x9003` | DateTimeOriginal | fotoğrafın yerel saatle ne zaman çekildiği |
| `0xA431` | BodySerialNumber | varsa kameranın seri numarası |
| `0x8825` | GPSInfo | enlem, boylam, yükseklik ve zaman taşıyan bir GPS IFD'sine ofset |

Exif ikinci bir IFD'de küçük resim (thumbnail) de taşıyabilir. Bazı düzenleyiciler ana görüntüyü kırpar ya da rötuşlar ama eski küçük resmi yerinde bırakır; bu yüzden küçük resim kırpılıp atılan kısmı gösterebilir.

XMP ikinci bir meta veri sistemidir; Adobe'nin getirdiği bir XML paketi. JPEG onu başka bir APP1 segmentinde, PNG bir `iTXt` bloğunda, WebP bir `XMP ` bloğunda, HEIC ise `mime` türünde bir öğede saklar. [WebP örneğinde](/tr/webp/) 0x72'de boş bir RDF belgesi olan bir XMP bloğu var. XMP çoğu zaman düzenleme geçmişini taşır: yazılımı, özgün dosya adını ve düzenleme adımlarını.

PNG'nin kendi metin blokları vardır: `tEXt` (Latin-1), `zTXt` (sıkıştırılmış) ve `iTXt` (UTF-8). Örneğin 0x21'deki `tEXt` bloğu `Comment` anahtar sözcüğünü ve `binary atlas sample` metnini tutar. Ekran görüntüsü araçları ve görüntü düzenleyiciler buraya çoğu zaman kendi adlarını ya da kaynak pencerenin başlığını yazar.

## Belgeler: Office özellikleri ve PDF Info sözlüğü

DOCX, XLSX ya da PPTX dosyası bir ZIP arşividir ve özellikleri iki XML parçasında yaşar:

- `docProps/core.xml`: `dc:creator` (yazar), `cp:lastModifiedBy`, `dcterms:created`, `dcterms:modified`, `cp:revision`, ayrıca başlık, konu ve anahtar sözcükler.
- `docProps/app.xml`: uygulama ve sürümü, şirket adı, şablon, toplam düzenleme süresi ve sayfa, sözcük ve karakter sayıları.

macOS `textutil` ile kaydedilmiş [DOCX örneğinde](/tr/docx/) `core.xml` ve `app.xml` boş öğelerdir; dosya yazar adı vermez. Yine de üçüncü bir parça taşır: `<generator>CocoaOOXMLWriter/2685.3</generator>` içeren `docProps/meta.xml`. Yazıcı kendini ve derleme numarasını yine de adlandırır. Tam ofis paketlerinin yazdığı belgeler `core.xml`'i genellikle kullanıcının hesap adından doldurur.

Ofis dosyaları meta veri denmeyen başka şeyler de saklar: yazar adlarıyla birlikte izlenen değişiklikler ve yorumlar, gizli slaytlar, konuşmacı notları, özgün çözünürlükleriyle ve kendi Exif'leriyle gömülü görüntüler ve gömülü nesnelerin özgün dosya adları.

PDF'te belge verisi için iki yer vardır. Belge bilgi sözlüğü, kapanışın (trailer) `/Info` ile gösterdiği düz bir nesnedir. [PDF örneğinde](/tr/pdf/) bu 7 numaralı nesnedir:

```
00000210: 6a0a 3c3c 202f 5469 746c 6520 2853 616d  j.<< /Title (Sam
00000220: 706c 6529 202f 5072 6f64 7563 6572 2028  ple) /Producer (
00000230: 6669 6c65 616e 6174 6f6d 792e 636f 6d29  fileanatomy.com)
```

Gerçek dosyalarda bu sözlük `/Author`, `/Creator` (özgün belgeyi oluşturan uygulama), `/Producer` (PDF'i yazan kütüphane), `/CreationDate` ve `/ModDate` alanlarını da tutar. İkinci yer, katalogdan başvurulan bir XMP akışıdır; genellikle aynı veriyi tekrarlar ve fazlasını da ekleyebilir.

PDF artımlı güncellemelere de izin verir: bir düzenleyici dosyayı yeniden yazmak yerine değişen nesneleri, yeni bir çapraz başvuru tablosunu ve yeni bir kapanışı dosyanın sonuna ekler. Eski nesneler dosyada kalır. Sildiğiniz bir metin ya da değiştirdiğiniz bir sayfa, artık başvurulmasa da byte'larda durabilir. "Farklı kaydet" ya da "en iyileştir" seçeneğiyle kaydetmek dosyayı genellikle eski sürümler olmadan yeniden yazar.

## Arşivler: adlar, sahipler ve saatler

Arşiv formatları dosya sistemi ayrıntılarını arşivin içine kopyalar.

**tar** her kayıt için sayısal kullanıcı ve grup kimliklerini, kullanıcı ve grup adlarını, izin bitlerini ve değiştirilme zamanını saklar. [tar örneğinde](/tr/tar/) ilk kaydın UID ve GID değeri 1000, adları ise `anatomy` ve `anatomy`'dir:

```
00000100: 0075 7374 6172 0030 3061 6e61 746f 6d79  .ustar.00anatomy
00000110: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000120: 0000 0000 0000 0000 0061 6e61 746f 6d79  .........anatomy
```

Kişisel bir bilgisayarda kullanıcı adı çoğu zaman sahibinin ilk adıdır. Modern tar araçlarının uzun adlar ve hassas zamanlar için eklediği PAX genişletilmiş başlıkları erişim zamanlarını, değişiklik zamanlarını ve genişletilmiş öznitelikleri de taşıyabilir.

**gzip**, araca aksi söylenmedikçe özgün dosya adını ve değiştirilme zamanını saklar. gzip örneğinde `anatomy.txt` adı 0x14'te, zaman ise 0x04'te durur. `acme-fatura.pdf` adlı bir dosyayı sıkıştırırsanız, `.gz` dosyasının adını değiştirseniz bile bu ad `.gz`'nin içinde kalır.

**ZIP** her kayıt için saat dilimi olmadan yerel saatle bir DOS tarihi ve saati, ayrıca Unix zamanları ve kullanıcı kimlikleri taşıyan isteğe bağlı ek alanlar saklar. Merkezi dizindeki "version made by" alanı ana sistemi kaydeder: ZIP örneği Unix der.

**7-Zip** UTC olarak 64 bitlik Windows FILETIME değerleri saklar. Örnekteki üç kaydın üçü de 2025-12-31 21:00:00 UTC der; bu, UTC+3 saat diliminde gece yarısıdır. Büyük olasılıkla bu zamanları ayarlayan makinenin yerel gece yarısıdır; bir UTC zaman damgası bile birinin nerede olduğuna böyle ipucu verebilir.

**ISO görüntüleri** birincil cilt tanımlayıcısında bir sistem tanımlayıcısı ve oluşturma zamanları kaydeder. [ISO örneği](/tr/iso/) 0x8008'de onu yazan işletim sistemini adlandıran `APPLE INC., TYPE: 0002` değerini ve kayıt zamanı olarak 2026-12-10 23:49:29'u taşır.

## Programlar ve derleme çıktıları

Derlenmiş programlar derleme makinesi hakkında ayrıntılar taşır. Bunların tamamını [PE, ELF ve Mach-O karşılaştırması](/tr/blog/pe-elf-macho-compared/) okuyor; gizliliği etkileyenler şunlar:

- **Hata ayıklama yolları.** Hata ayıklama bilgisiyle derlenmiş bir Windows programının hata ayıklama dizininde, PDB dosyasının tam yolunu taşıyan bir CodeView kaydı (`RSDS`) bulunur. Bu yol çoğu zaman `C:\Users\ad\source\repos\...` gibi geliştiricinin kullanıcı adını içerir. PE örneğinde hata ayıklama dizini yok. Hata ayıklama bilgisiyle derlenmiş ELF ve Mach-O dosyaları kaynak yollarını DWARF bölümlerinde taşır.
- **Derleme zaman damgaları.** PE `TimeDateStamp`, derleme yeniden üretilebilir olacak şekilde ayarlanmadıkça bağlama zamanını kaydeder. Örnekteki değer, 1970'ten tam 1.700.000.000 saniye sonrası, büyük olasılıkla bilerek ayarlandı.
- **Araç zinciri sürümleri.** PE dosyalarındaki Rich başlığı derleyici ve bağlayıcı derlemelerini listeler. Mach-O'nun `LC_BUILD_VERSION`'ı SDK'yı ve bağlayıcıyı, glTF örneğinin `asset.generator` alanı ise dışa aktarıcıyı ve sürümünü adlandırır.
- **Derleme kimlikleri ve UUID'ler.** Bunlar tek bir derlemeyi tam olarak tanımlar. Çökme raporlarını eşlemek için yararlıdır ve aynı dosyanın iki kopyasını eşlemek için de aynı ölçüde yararlıdır.

## Hâlâ dosyada duran silinmiş veri

Bazı formatlar alanı silmeden serbest bırakır. En açık örnek SQLite'tır. Satırlar silindiğinde sayfaları bir serbest listeye (freelist) girer ve daha sonra yeniden kullanılır; `secure_delete` pragması açık değilse eski byte'lar oldukları yerde kalır.

[SQLite örneğinde](/tr/sqlite/) dört sayfalık bir serbest liste var. 0x20'deki başlık alanı gövde (trunk) sayfası 6'yı gösterir, 0x24'teki alan ise toplam 4 sayfa der. Sayfa 6 0xA00'da başlar ve yaprak sayfaları 7, 8 ve 5'i listeler:

```
00000a00: 0000 0000 0000 0003 0000 0007 0000 0008  ................
00000a10: 0000 0005 3030 3030 3030 3030 3030 3030  ....000000000000
```

Bu sayfanın 0xA14'ten başlayan 480 kullanılmayan byte'ı hâlâ `0x30` byte'larını, yani `0` karakterini tutar: canlı `fruit` tablosunun taşma zincirinde sakladığı uzun notla aynı dolgu. Sayfa 7 ve 8 de aynıdır. Hiçbir sorgu bu byte'ları döndürmez ama dosyaya sahip olan herkes onları okuyabilir. `VACUUM` çalıştırmak veritabanını serbest sayfalar olmadan yeniden kurar.

Kaldırılmış içeriğin yaşayabileceği başka yerler: PDF artımlı güncellemeleri, izlenen değişiklikleri olan Office dosyaları, Exif küçük resimleri, bir disk görüntüsünde kümenin sonundaki boşluk (slack) ve bu sitenin gri gösterdiği, yapılar arasındaki eşlenmemiş bölgeler.

## Bir dosyayı paylaşmadan önce nasıl kontrol edersiniz

1. **Her alanı gösteren bir araçta açın.** Bu sitede dosyayı herhangi bir format sayfasına bırakın: byte haritası her alanı değeriyle listeler, tarayıcınızda çalışır ve dosya yüklenmez. Ofis dosyasının özellikleri ZIP'in içinde sıkıştırılmıştır: okumak için İçerik sekmesinde `docProps/core.xml` ve `docProps/app.xml` yanındaki Aç düğmesine basın.
2. **Metin alanlarını arayın.** Adınızı, kullanıcı adınızı, bilgisayarınızın adını, `/Users/`, `C:\Users\`, e-posta adreslerini ve şirket adlarını arayın.
3. **Tarihleri kontrol edin.** Oluşturma ve değiştirilme zamanları bir anlatımla çelişebilir ya da bir saat dilimini ele verebilir.
4. **Fotoğraflarda GPS verisine bakın.** Bir Exif `GPSInfo` etiketi koordinatların bulunduğu anlamına gelir.
5. **Sonun ötesine bakın.** Formatın son yapısından sonraki veri normal görüntüleyicilerde görünmez. Overlay'leri [adli analiz yazısı](/tr/blog/file-forensics-overlays-polyglots-carving/) anlatıyor.
6. **Temizleyin, sonra yeniden kontrol edin.** Meta verisiz bir kopya dışa aktarmak, ofis paketlerindeki belge denetleyicisini kullanmak ya da bir görüntüyü Exif olmadan yeniden kaydetmek genellikle işe yarar; ama bazı araçlar küçük resimleri, XMP'yi ya da gömülü dosyaları geride bırakır. Sonucu aynı yolla doğrulayın.

## Temizlemenin kaldırmadıkları

Meta veri temizleme alanları boşaltır. İçeriği değiştirmez. Bir fotoğraf, yansımalar, sokak tabelaları ve ekranlar dahil kameranın gördüğünü göstermeye devam eder. Bir belge yazım üslubunu, şablonunu ve bazı durumlarda kopya başına farklı sözcükler ya da boşluklar gibi gizli izleri korur. Dosya sistemi de dosya için kendi zamanlarını ve sahibini tutar; ancak bunlar dosyanın byte'larının parçası değildir ve dosyayla birlikte gönderilmez. İstisna, tar, ZIP ve 7-Zip'in yaptığı gibi bir arşivin onları içine kopyalamasıdır.

## Sık sorulan sorular

### Ekran görüntüsü meta veri içerir mi?

Genellikle bir kamera fotoğrafından daha az, ama çoğu zaman biraz: PNG yazılım adı, oluşturma zamanı ya da renk profili taşıyan metin blokları içerebilir, bazı araçlar XMP ekler. `tEXt`, `iTXt` ve `eXIf` bloklarına bakın.

### Sosyal ağlar Exif verisini siler mi?

Büyük platformların çoğu başkalarına gösterdiği kopyadan Exif'i siler; ama politikalar farklıdır ve değişir, özgün yükleme saklanıyor olabilir. Güvenli yol, konum ve cihaz verisini yüklemeden önce kendiniz kaldırmaktır.

### PDF'e yazdırdığımda PDF'teki meta veri kalkar mı?

PDF'e yazdırmak yeni bir dosya oluşturur ve özgün dosyanın artımlı güncellemelerini bırakır; ancak yeni dosya kendi `/Producer`, `/Creator` ve tarihlerini alır, bazı yazıcılar `/Author` alanını da hesap adınızdan doldurur. Sonucun bilgi sözlüğünü kontrol edin.

### Bir ZIP dosyası kullanıcı adımı ele verebilir mi?

ZIP formatının kendisi dosya adlarını, zamanları ve bir ana sistemi saklar. Bazı Unix araçlarının yazdığı ek alanlar sayısal kullanıcı ve grup kimliklerini ekler. İçindeki bir tar arşivi ise kullanıcı ve grup adlarını doğrudan saklar.

### Bir dosyadaki tüm meta veriyi yüklemeden nasıl görürüm?

Dosyayı bu sitede açın. Ayrıştırma tarayıcınızda yapılır ve byte haritası metin blokları, Exif etiketleri, PDF özellikleri ve arşiv başlıkları dahil her alanı gösterir. Bir arşivin ya da ofis belgesinin içindeki dosyalar İçerik sekmesinden açılır.
