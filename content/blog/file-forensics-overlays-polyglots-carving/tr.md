---
title: Dosya adli analizi: overlay, polyglot ve carving
description: Formatın sonundan sonraki veri, aynı anda iki format olan dosyalar ve ham byte'lardan kurtarılan dosyalar: nasıl çalışır ve nasıl tespit edilir.
date: 2026-12-11
updated: 2026-12-26
tags: adli analiz, overlay, polyglot, dosya oyma, sona eklenmiş veri, entropi
formats: pe, png, zip, sqlite, jpeg, gif, pdf
---

Dosya adli analizinin merkezinde üç teknik durur ve üçü de tek bir olgudan doğar: bir ayrıştırıcı yalnızca yapısının gösterdiği byte'ları okur. **Overlay**, bir formatın son yapısından sonra eklenmiş veridir; program ya da görüntü yine çalışır ve fazladan byte'lar görünmeden taşınır. **Polyglot**, aynı anda iki format olarak geçerli bir dosyadır; çünkü her format yapısını farklı bir yerde arar, genellikle biri başta, biri sonda. **Carving** (dosya oyma), bir disk görüntüsü, bir bellek dökümü ya da başka bir dosyanın kullanılmayan bölgeleri gibi ham byte'lardan dosya kurtarır: önce imzaları arar, sonra dosyanın nerede bittiğini bulmak için her formatın kendi kurallarını kullanır. Bu yazı her tekniği bu sitedeki örnek dosyalar üzerinde, kendiniz kontrol edebileceğiniz ofsetlerle gösteriyor.

## Bir format nerede biter

Sona eklenmiş herhangi bir şeyi tespit etmek için formatın kendisinin nerede durduğunu bilmek gerekir. Formatlar bu soruyu üç yolla yanıtlar.

**Bir son işareti.** Format son öğesi olarak sabit bir yapı yazar.

| Format | Son işareti | Byte'lar |
|---|---|---|
| PNG | `IEND` bloğu | `00 00 00 00 49 45 4E 44 AE 42 60 82` |
| JPEG | EOI işaretçisi | `FF D9` |
| GIF | sonlandırıcı | `3B` |
| ZIP | merkezi dizin sonu kaydı | `50 4B 05 06` + 18 byte + yorum |
| PDF | `startxref`'ten sonra `%%EOF` | `25 25 45 4F 46` |

Örnekler tam olarak böyle biter. [sample.png](/tr/png/) 0x81'de `49 45 4E 44 AE 42 60 82` ile, [sample.jpg](/tr/jpeg/) `FF D9` ile, [sample.gif](/tr/gif/) `3B` ile, [sample.zip](/tr/zip/) ise 22 byte'lık son kaydıyla biter.

**En uzaktaki yapı.** Çalıştırılabilir dosyaların son işareti yoktur. Bir PE dosyasının sonu, son bölümün ham verisinin ya da varsa sertifika tablosunun sonudur. Bir ELF dosyası, en uzaktaki program segmentinin, bölümün ya da başlık tablosunun bittiği yerde biter.

**Bildirilmiş bir uzunluk.** RIFF, GLB ve ISO medya dosyaları toplam boyutu bildirir ya da son kutularını dosyanın sonunda bitirir; ondan sonraki her şey fazladır.

PDF dikkat ister: artımlı güncelleme mekanizması yüzünden bir dosya, kaydedilen her sürüm için bir tane olmak üzere birkaç `%%EOF` işareti taşıyabilir. Dosyayı yalnızca sonuncusu bitirir.

## Overlay: sondan sonraki veri

Overlay, formatın sonundan sonraki her türlü veridir. Formattaki hiçbir şey onu göstermez; bu yüzden normal araçlar onu görmezden gelir, program çalışır, görüntü açılır. Meşru kullanımlar yaygındır:

- **Kurulum programları ve kendiliğinden açılan arşivler** yüklerini, kendi dosyasını okuyup sondaki kısmı açan küçük bir programın arkasına ekler.
- Windows programlarındaki **Authenticode imzaları** dosyanın sonunda durur. PE sertifika tablosu veri dizini onları adresle değil dosya ofsetiyle gösterir, çünkü hiçbir zaman belleğe yüklenmezler.
- **Oyun ve uygulama kaynakları** bazen onları okuyan çalıştırılabilir dosyanın arkasına eklenir.

Bu sitedeki PE örneğinde bilerek konmuş bir overlay var. Son bölümü olan `.rdata` 0x600 dosya ofsetinde başlar ve 512 byte uzunluğundadır; yani PE formatı 0x800'de biter. Dosya ise 2.064 byte'tır:

```
000007f0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000800: 4649 4c45 414e 4154 4f4d 592d 4f56 4c00  FILEANATOMY-OVL.
```

0x800'de on altı byte durur: `FILEANATOMY-OVL` ve bir NUL; hiçbir başlık onlara başvurmaz. [hello.exe](/tr/pe/) dosyasını açın; byte haritası onları sona eklenmiş veri olarak işaretler ve bir not düşer: 16 byte, byte başına 3,63 bit entropi. 0x800'de biten bir bölüm tablosu ve 2.064 byte'lık dosya boyutu kanıtın tamamıdır. Hiçbir şeyi tahmin etmek gerekmez.

Overlay'in ne içerdiği ayrı bir sorudur. Bu site sona eklenmiş byte'ların [entropisini](/tr/glossary/entropy/) raporlar ve vardığı sonucu "büyük olasılıkla" diye ifade eder: byte başına 8 bite yakınsa büyük olasılıkla sıkıştırılmış ya da şifrelenmiş veri, 4'ün altındaysa büyük olasılıkla metin, tablo ya da dolgu, tamamı sıfırsa büyük olasılıkla dolgu. Entropi byte'lar hakkında bir ipucudur, amaçları hakkında bir bulgu değil. Overlay bilinen bir imzayla başlıyorsa aşağıda anlatılan oyma işlemi onu adlandırır.

Overlay'ler meraktan öte önem taşır. İmzalı bir Windows programına eklenen veri dosya özetini değiştirir ve bir imza kontrolünün onu kapsayıp kapsamadığı verinin nerede durduğuna bağlıdır. Bir Mach-O dosyasına eklenen veri ise kod imzasını bozar; bunu [çalıştırılabilir dosyalar karşılaştırması](/tr/blog/pe-elf-macho-compared/) anlatıyor.

## Polyglot: tek dosya, iki format

Bir polyglot iki ayrıştırıcıyı aynı anda tatmin eder. Olağan tarif, baştan okunan bir formatı sondan okunan bir formatla birleştirmektir. İkinci yarı için klasik seçim ZIP'tir, çünkü merkezi dizini ve son kaydı dosyanın sonunda durur ve okuyucular onları geriye doğru arar. Sebebini [ZIP yazısı](/tr/blog/why-zip-is-read-from-the-end/) anlatıyor.

Görmek için bir tane ürettik: 137 byte'lık PNG örneği ve ardından 259 byte'lık ZIP örneği, toplam 396 byte. Birleştikleri yer:

```
00000078: c159 a80b 3a00 0000 0049 454e 44ae 4260  .Y..:....IEND.B`
00000088: 8250 4b03 0414 0000 0000 0000 608a 5db3  .PK.........`.].
```

PNG 0x88'de `AE 42 60 82` ile biter, ZIP'in ilk yerel başlığı `50 4B 03 04` ise 0x89'da başlar. Farklı okuyucuların gördükleri:

- **Bu site** bir PNG tanır (kararı 0. ofsetteki imza verir) ve iki bulgu raporlar: 0x89'dan itibaren 259 byte "sona eklenmiş veri (overlay)" ve 0x89'da gömülü bir ZIP; ZIP okuyucusu bu byte'ları kabul ettiği için doğrulanmış olarak.
- Aynı dosya üzerinde çalıştırılan **Python'un `zipfile` modülü** iki kaydı da (`hello.txt` ve `notes/readme.md`) listeledi ve `hello.txt`'yi doğru okudu. ZIP'in son kaydı hâlâ merkezi dizinin 121. ofsette olduğunu söylüyor; PNG öne konmadan önce bu doğruydu, gerçek konum artık 258. Modül son kaydı arkadan arayarak buldu ve 137 byte'lık kaymayı düzeltti.
- **PNG yapısı** `IEND`'de biter ve içindeki hiçbir şey o bloğun ötesini göstermez.

Sırayı tersine çevirmek de bu site için çalışır: ardından PNG gelen bir ZIP, sona eklenmiş verisi olan ve 259. ofsette gömülü bir PNG taşıyan bir ZIP olarak tanınır. Burada ZIP'in kendi ofsetleri hâlâ doğrudur, ama son kaydı son 22 byte artı yorumda bekleyen bir okuyucunun daha geriye araması gerekir.

Polyglot'lar iyi ve kötü sebeplerle kullanılır. Meşru olanlar arasında kendiliğinden açılan arşivler (bir program artı bir ZIP) ve ayrıştırıcı test dosyaları vardır. Kötüye kullanım ise yalnızca ilk byte'ları kontrol eden bir filtrenin önünden bir arşivi kaçırmayı ya da bir görüntü kontrolünün kabul ettiği, sonra başka bir ayrıştırıcının çalıştırdığı bir dosya sunmayı içerir. Savunma tespitle aynıdır: yapının tamamını ayrıştırın, ilk formatın nerede bittiğini bulun ve ondan sonraki her şeye güvenilmeyen veri gibi davranın.

## Carving: dosyaları imzalarından bulmak

Carving, hiçbir dizin ya da dosya sistemi dosyaların nerede olduğunu söylemediğinde dosya kurtarır: ayrılmamış disk alanındaki silinmiş dosyalar, bir bellek dökümündeki dosyalar, bir posta deposundaki ekler ya da başka bir dosyanın kullanılmayan bölgelerine gömülmüş dosyalar. Bir oyucu üç iş yapar:

1. **Adayları bulur.** İmzaları arar. Bunları, hangisinin 0. ofsette, hangisinin daha derinde (örneğin tar'ın başlığının 257 byte içindeki `ustar`) durduğunu belirterek [dosya imzaları rehberi](/tr/blog/file-signatures-guide/) listeliyor.
2. **Tesadüfi eşleşmeleri eler.** Kısa imzalar, özellikle sıkıştırılmış verinin içinde, tesadüfen ortaya çıkar; bu yüzden her aday bir makullük kontrolünden geçmelidir.
3. **Sonu bulur.** Adayın kendi yapısı ne kadar uzun olduğunu söyler.

Bu site açtığı her dosyada küçük bir oyucu çalıştırır; ama yalnızca ayrıştırıcısının eşlemediği bölgelerde. Böylece aslında dış formatın parçası olan bir dosyayı hiçbir zaman "bulmaz". İmza tablosu 41 formatı kapsar. Tesadüfi eşleşmelere karşı kontroller belirgindir:

| Aday | Yalnızca şu durumda kabul edilir |
|---|---|
| `MZ` | 0x3C ofsetindeki 32 bitlik işaretçi `PE\0\0`'a götürüyorsa |
| `FF D8 FF` | sonraki byte makul bir segment başlatıyorsa: APPn (`E0`–`EF`), DQT, DHT, SOF0–SOF3 ya da yorum |
| `7F 45 4C 46` | sınıf ve veri byte'ları 1 ya da 2, sürüm byte'ı 1 ise |
| `89 50 4E 47 ...` | ilk blok 13 uzunluğunda `IHDR` ise |
| `47 49 46 38` | ardından `37 61` ya da `39 61` geliyorsa, yani `GIF87a` ya da `GIF89a` okunuyorsa |
| `FORM` | 8. ofsette `AIFF` ya da `AIFC` varsa |
| WebAssembly | başlığı sıfırdan büyük boyutlu, bilinen bir bölüm kimliği izliyorsa |

BMP, MP3 çerçeveleri, TGA, OBJ ve gzip gibi imzası kısa olan ya da hiç olmayan formatlar aramanın tamamen dışında bırakılır, çünkü sıkıştırılmış verinin içinde tesadüfen ortaya çıkarlar. Bir aday kontrolü geçtikten sonra, sitenin bir bulgu raporlaması için formatın tam ayrıştırıcısının da byte'ları kabul etmesi gerekir; raporlanan aralık da o ayrıştırıcının eşlediği aralıktır.

### Zor olan sonu bulmak

Oyulan bir dosyanın başı bir imzadır. Sonu değildir. İyi bir oyucu formatın kurallarını kullanır:

- **Uzunluğa dayalı formatlar** (RIFF, MP4 kutuları, GLB, PE bölüm tablosu, SQLite sayfa sayısı × sayfa boyutu) boyutlarını bildirir.
- **İşarete dayalı formatlar** (JPEG `FF D9`, PNG `IEND`, GIF `3B`) işarette biter; ama işaret bir JPEG'in gömülü küçük resminin içinde de görünebilir, bu yüzden bir JPEG oyucusu iç içe görüntüleri atlamalıdır.
- **Dizine dayalı formatlar** (ZIP) sonda duran son kayda ihtiyaç duyar; bu yüzden `PK\x03\x04`'te başlayan bir oyucu ileriye doğru `PK\x05\x06` aramalı ve ofsetlerinin uyduğunu kontrol etmelidir.

Carving, bir dosyanın tek ve kesintisiz bir parça hâlinde saklandığını varsayar. Parçalanmış bir diskte dosyanın ikinci yarısı başka bir yerde olabilir; sabit bir boyutta ya da bir sonraki imzada kesen bir oyucu bozuk bir dosya döndürür. Bu, herhangi bir aracın değil tekniğin sınırıdır.

## Bir dosyanın içindeki silinmiş veri

Carving, serbest bırakılan alanı tutan tek dosyaların içinde de çalışır. Standart örnek SQLite'tır: silinen satırlar sayfalarını bir serbest listede bırakır ve eski byte'ları, sayfa yeniden kullanılana ya da veritabanı vakumlanana kadar kalır.

[SQLite örneğinde](/tr/sqlite/) 0x20'deki başlık serbest liste gövde sayfası 6'yı gösterir, 0x24 ise 4 serbest sayfa olduğunu söyler. 0xA00'daki sayfa 6 yaprak sayfaları 7, 8 ve 5'i listeler ve bu listeden sonraki 480 byte, 0xA14'ten itibaren, önceki içerikten kalan `0x30` byte'larını hâlâ tutar:

```
00000a00: 0000 0000 0000 0003 0000 0007 0000 0008  ................
00000a10: 0000 0005 3030 3030 3030 3030 3030 3030  ....000000000000
```

Hiçbir SQL sorgusu bu byte'ları döndürmez. Byte düzeyinde bir okuyucu onları gösterir; SQLite'ın hücre formatını anlayan bir kayıt oyucusu da onlardan satırları yeniden kurmayı deneyebilir. Bunun gizlilik açısından ne anlama geldiğini [meta veri yazısı](/tr/blog/file-metadata-and-privacy/) anlatıyor.

## Kesilme de bir şey anlatır

Erken biten bir dosya da kanıttır: yarıda kalmış bir indirme, arızalı bir ortamdan kopya ya da bir disk görüntüsünden yanlış uzunlukta kesilmiş bir dosya. Son yapıları olan formatlar kesilmeyi görünür kılar. Son byte'larını kaybeden bir ZIP, son kaydını ve merkezi dizinini kaybeder; bunlara dayanan bir okuyucu hiçbir şey bulamaz, oysa baştaki yerel başlıklar hâlâ sağlam olabilir.

Bir ayrıştırıcının bunu ne kadar çabuk fark ettiği formata ve ayrıştırıcıya bağlıdır. [En küçük geçerli dosyalar ölçümümüz](/tr/blog/smallest-valid-files/) için 26 minimal dosyanın her birinin son byte'ını silip yeniden ayrıştırdık. 19'unda bu sitenin ayrıştırıcıları hasarı raporladı. 7'sinde raporlamadı; bu da eksik bir byte'ın, formattaki ya da ayrıştırıcının kontrol ettiği hiçbir şey ona bağlı olmadığı için nerede fark edilmeden kaldığını gösteriyor.

## Şüpheli bir dosya için kontrol listesi

1. **Formatı tanıyın:** önce imzadan, sonra ikinci alanla (sürüm, form türü, marka, `e_lfanew`) doğrulayın.
2. **Yapının tamamını ayrıştırın** ve nerede bittiğini not edin.
3. **Dosya boyutuyla karşılaştırın.** Her fark bir overlay'dir; dosya daha kısaysa kesilmedir.
4. **Eşlenmemiş bölgelere bakın:** yapının yalnızca sonrasına değil içine de; bölümler arasındaki boşluklar, bir bloktan sonraki boşluk, serbest sayfalar.
5. **Sona eklenmiş ya da eşlenmemiş byte'larda imza arayın.** Gerçek bir ayrıştırıcının kabul ettiği bilinen bir imza gömülü bir dosyadır. Bir ayrıştırıcının reddettiği eşleşme büyük olasılıkla tesadüftür.
6. **Entropiyi yalnızca ipucu olarak kullanın.** Byte'ların metne, yapıya ya da sıkıştırılmış veya şifrelenmiş veriye benzeyip benzemediğini söyler; ne olduklarını asla söylemez.
7. **Ofsetleri not edin.** Her bulgu, başkasının kontrol edebileceği bir byte aralığını göstermelidir.

Bu site bir dosyayı açtığınızda 1'den 6'ya kadar olan adımları tarayıcınızda uygular ve her bulgu kendi byte aralığını gösterir.

## Sık sorulan sorular

### PE dosyasında overlay nedir?

Son bölümün ham verisinin bitişinden sonra gelen ve hiçbir başlığın göstermediği veri. Kurulum programları, kendiliğinden açılan arşivler ve bazı paketleyiciler yüklerini orada tutar. Authenticode imzaları da dosyanın sonunda durur ama sertifika tablosu dizini onlara başvurur; bu yüzden bir ayrıştırıcı onları başvurulmamış bir overlay'den ayırabilir.

### Polyglot dosya zararlı mıdır?

Kendi başına değil. Kendiliğinden açılan arşivler de birçok ayrıştırıcı test dosyası da polyglot'tur. Bir polyglot, bir sistem dosyayı bir format olarak kontrol edip başka bir sistem onu sonradan farklı bir format olarak işlediğinde sorun olur.

### Dosya oyma ile dosya kurtarma arasındaki fark nedir?

Dosya kurtarma genellikle silinmiş kayıtları geri getirmek için bir dosya sisteminin kayıtlarını okumak demektir. Carving dosya sistemini yok sayar ve dosyaları içeriklerinden bulur: imzalar ve iç yapı. Dosya sistemi meta verisi yok olduğunda da çalışır, ama adları, tarihleri ya da parçalanmış dosyaları güvenilir biçimde geri getiremez.

### Oyucular neden bu kadar çok sahte JPEG ya da EXE bulur?

İmzaları kısadır. `FF D8 FF` ve `MZ` sıkıştırılmış veride ve rastgele byte'larda tesadüfen ortaya çıkar. Dikkatli bir oyucu sonraki alanları kontrol eder, örneğin geçerli bir JPEG segment işaretçisini ya da `MZ`'nin gösterdiği ofsetteki bir PE başlığını, ve adayı kabul etmeden önce ayrıştırır.

### Entropi bir verinin şifrelenmiş olduğunu kanıtlayabilir mi?

Hayır. Sıkıştırılmış ve şifrelenmiş veri ikisi de byte başına 8 bite yakın puan alır. Entropi olasılıkları daraltır, kararı yapı verir: bir sıkıştırma başlığı, bir şifreleme başlığı ya da bilinen bir format imzası.
