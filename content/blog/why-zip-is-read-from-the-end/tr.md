---
title: ZIP dosyası neden sondan okunur
description: ZIP arşivi içindekiler tablosunu en sonda tutar. Bu, kendini açan arşivleri, eklenmiş veriyi ve yarım bir ZIP'in neden çoğu zaman açılamadığını açıklar.
date: 2026-12-11
updated: 2026-12-26
tags: zip, arşivler, merkezi dizin, docx, apk
formats: zip
---

Çoğu dosya formatı başlığını en başa koyar. ZIP ise en önemli parçasını, içindekiler tablosunu, sona koyar. Bir unzip aracı dosyayı açarken son byte'lara gider ve geriye doğru okur.

## Merkezi dizin sonu kaydı

ZIP dosyasındaki son yapı, merkezi dizin sonu kaydıdır (end of central directory): 22 byte ve isteğe bağlı bir yorum. [ZIP sayfasındaki](/tr/zip/) 259 byte'lık örnekte şöyle görünür:

```
000000ed: 504b 0506 0000 0000 0200 0200 7400 0000  PK..........t...
000000fd: 7900 0000 0000                           y.....
```

Little-endian sayılar olarak okunduğunda:

| Byte'lar | Alan | Değer |
|---|---|---|
| `50 4B 05 06` | İmza | `PK\x05\x06` |
| `00 00` | Bu diskin numarası | 0 |
| `00 00` | Dizinin başladığı disk | 0 |
| `02 00` | Bu diskteki girdi sayısı | 2 |
| `02 00` | Toplam girdi sayısı | 2 |
| `74 00 00 00` | Dizin boyutu | 116 byte |
| `79 00 00 00` | Dizin ofseti | 121 |
| `00 00` | Yorum uzunluğu | 0 |

Kayıt, merkezi dizinin nerede başladığını (121. ofset) ve ne kadar sürdüğünü söyler. Okuyucu oraya atlar ve her dosya için bir girdi bulur: ad, boyutlar, CRC-32, sıkıştırma yöntemi ve o dosyanın yerel başlığının ofseti.

## Adım adım okuma

Bir okuyucunun aynı 259 byte'lık dosyada yaptığı bütün hamleler aşağıda. Bu sıra byte'ların sırası değildir: okuma 0xED'de başlar, 0x79'a döner ve 0. ofsete ancak ondan sonra gelir.

| Adım | Ofset | Byte | Okuyucu ne yapar |
|---|---|---|---|
| 1 | 0xED | 22 | `50 4B 05 06` imzasını bulur ve son kaydı okur: 2 girdi, dizin 0x79'da |
| 2 | 0x79 | 55 | Dizinin 1. girdisini okur: `hello.txt`, sıkıştırılmamış, 17 byte, yerel başlık 0x0'da |
| 3 | 0xB0 | 61 | Dizinin 2. girdisini okur: `notes/readme.md`, Deflate, sıkıştırılmış hâli 20, açılmış hâli 121 byte, yerel başlık 0x38'de |
| 4 | 0x0 | 39 | Verinin nerede başladığını öğrenmek için `hello.txt` dosyasının yerel başlığına atlar |
| 5 | 0x27 | 17 | Veriyi olduğu gibi okur ve `0x69871DB3` CRC-32 değeriyle karşılaştırır |
| 6 | 0x38 | 45 | `notes/readme.md` dosyasının yerel başlığına atlar |
| 7 | 0x65 | 20 | 20 byte'ı açıp 121 byte elde eder ve `0x1B52E780` CRC-32 değeriyle karşılaştırır |

Arşivi listelemek için ilk 3 adım yeter. Tek bir dosyayı çıkarmak için de, önünde kaç dosya olursa olsun, bir atlama ve bir okuma daha gerekir.

2. adımdaki dizin girdisi şöyle görünür:

```
00000079: 504b 0102 1403 1400 0000 0000 0060 8a5d  PK...........`.]
00000089: b31d 8769 1100 0000 1100 0000 0900 0000  ...i............
00000099: 0000 0000 0000 0000 8001 0000 0000 6865  ..............he
000000a9: 6c6c 6f2e 7478 74                        llo.txt
```

Girdi `50 4B 01 02` ile başlar. CRC-32 girdinin 16. ofsetinde (`B3 1D 87 69`), iki boyut 20 ve 24. ofsetlerde (`11 00 00 00`, ikisi de 17 byte), ad uzunluğu 28. ofsette (`09 00`), yerel başlığın ofseti ise 42. ofsettedir (`00 00 00 00`).

Boyutlar dizinde zaten varken yerel başlık neden okunur? Çünkü yerel başlığın 26 ve 28. ofsetlerinde kendi ad uzunluğu ve ek alan uzunluğu vardır; ek alanı dizindekinden uzun ya da kısa olabilir. Veri, 30 artı bu iki uzunluk kadar ileride başlar: `hello.txt` için 0 + 30 + 9 + 0 = 39, yani 0x27.

Bu hamleleri hex görünümünde izlemek için [ZIP sayfasındaki](/tr/zip/) Okuma sırası sekmesini açın. Sekme kendi ZIP dosyanızda da çalışır; dosya tarayıcıda okunur, hiçbir yere yüklenmez.

## Kaydı bulmak

Yorum boşsa kayıt tam olarak son 22 byte'tır. Ancak yorum 65.535 byte'a kadar uzayabilir ve dosyanın başında kayda işaret eden hiçbir şey yoktur. Bu yüzden okuyucu sondan geriye doğru `50 4B 05 06` arar. 65.557 byte'tan (22 artı en uzun yorum) daha geriye bakması hiçbir zaman gerekmez.

Bu dört byte bazen sıkıştırılmış verinin ya da yorumun içinde tesadüfen geçer. Dikkatli okuyucular, aday kayıttaki dizin ofseti ve boyutunun gerçekten bir `50 4B 01 02` merkezi dizin başlığına denk geldiğini kontrol etmeden ona güvenmez.

## Dizin neden sona kondu

ZIP 1989'da yayımlandı. O yılın şubat ayına ait belgeleri, formatın birden çok diske, yani o günün disketlerine yayılacak şekilde tasarlandığını söyler. Baştaki bir tabloyu sonradan doldurmak, kullanıcıdan ilk disketi yeniden istemek demektir. Tablo sonda olunca arşivi yazan program, her dosyayı küçük bir yerel başlıkla sırayla yazıp geçebilir. Bütün dosyalar yazıldığında tüm ofsetleri bilir ve merkezi dizini tek geçişte yazar. Disk numarası alanları da bu tasarımın parçasıdır: son kayıt son diskettedir ve bu alanlar dizinin hangi diskte başladığını söyler.

Parquet tabloları da aynı nedenle böyle yazılır: [Parquet dosyasının alt bilgisi](/tr/blog/inside-a-parquet-file/) en son yazılır, ilk okunur.

Sırayla yazmanın bir inceliği daha var. Program, dosyayı sıkıştırdıktan sonra geri dönüp boyutunu başlığa yazamıyorsa genel amaçlı bayrakların 3. bitini açar ve boyutları ile CRC-32'yi dosya verisinden sonra bir veri tanımlayıcıya (data descriptor) yazar. Yerel başlıkta o zaman sıfırlar durur; okuyucu gerçek boyutları merkezi dizinden alır.

## 4 GiB'ı aşan arşivler

Son kayıtta girdi sayısı için 16 bit, dizin ofseti ve boyutu için 32 bit vardır. 65.535'ten çok girdisi olan ya da dizin ofseti veya boyutu bu alanlara sığmayan arşivler ZIP64 kullanır. O zaman yetersiz kalan alanlar `FF` ile doldurulur ve son kaydın hemen önünde 20 byte'lık bir bulucu (`50 4B 06 07`) yer alır. Bulucu, 64 bitlik alanları olan ZIP64 son kaydının (`50 4B 06 06`) ofsetini verir. Okuma yönü değişmez, yalnızca bir atlama eklenir.

## Bunun sonuçları

ZIP'in önündeki veri çoğu okuyucuyu rahatsız etmez. Windows için hazırlanmış, kendini açan (SFX) bir ZIP, sonuna arşiv eklenmiş bir programdır: Windows programı dosyanın başından çalıştırır, unzip araçları arşivi sondan bulur. Bazı okuyucular arşivin tamamı kaydırıldığında ofsetleri düzeltir; düz birleştirmeyle yapılmış SFX dosyalarının açılabilmesi bu sayededir. Dizin, son kaydın başladığı yerde biter; gerçek başlangıcı bu yüzden son kaydın konumundan dizin boyutu çıkarılarak bulunur. Bu değerle kayıtta yazan ofset arasındaki fark, diğer bütün ofsetlerin de kayma miktarıdır.

Öndeki byte'ların bir Windows programı olması gerekmez. Python zipapp'leri bir `#!` satırıyla başlar, çalıştırılabilir bir JAR da bir kabuk betiğiyle başlayabilir. [ZIP sayfası](/tr/zip/) bu dosyaları da açar: baştaki byte'lar "Arşivden önceki veri" adlı tek bir alan olur. ZIP ile biten bir Windows, Linux ya da macOS programı ise program olarak gösterilir, İçerik sekmesi ZIP'teki dosyaları listeler. İmzası ZIP'ten sonra gelen Windows programlarında da böyledir.

Ekleme ters yönde de işler. Yeni bir dosya, verisi eski dizinin üzerine yazılıp ardından yeni bir dizin yazılarak eklenebilir; arşivin geri kalanını yeniden yazmak gerekmez.

Yarım kalmış bir indirme ise önce dizini kaybeder. Yalnızca dizine güvenen bir okuyucu hiçbir şey göremez, oysa dosyaların çoğu hâlâ eksiksiz olabilir. Kurtarma araçları bunun yerine baştan `50 4B 03 04` yerel başlıklarını tarar.

## Office dosyaları, APK'ler ve JAR'lar

DOCX, XLSX, PPTX, APK, JAR ve EPUB dosyalarının hepsi, içindeki girdi adları önceden belirlenmiş ZIP arşivleridir. EPUB'ın ilk girdi için de bir kuralı vardır: bu girdi `mimetype` adlı, sıkıştırılmamış ve ek alanı olmayan bir dosya olmalıdır. Böylece 30 byte'lık yerel başlık ve addan hemen sonra, 38. ofsette `application/epub+zip` metni yer alır ve bir araç kitabı dizini okumadan, dosyanın başından tanıyabilir.

[ZIP sayfası](/tr/zip/) yerel başlıkları, merkezi dizini ve bu son kaydı alan alan gösterir; İçerik sekmesi de dizinden okunan girdileri listeler. Bir girdinin yanındaki Aç düğmesi yalnızca o dosyayı tarayıcıda açar, CRC-32'sini denetler ve byte'larını gösterir; sınır 64 MB'tır, şifreli girdiler açılmaz.

## Sık sorulan sorular

### ZIP dosyası baştan okunabilir mi?

Evet, ama güvenilir biçimde değil. Akıştan okuyan bir araç yerel başlıkları (`50 4B 03 04`) 0. ofsetten başlayarak gezebilir; kurtarma araçları da dizin kayıpken bunu yapar. Bu yolla dizinden silinmiş dosyalar da listelenebilir. Bayrakların 3. biti açıksa ve yerel boyutlar 0 ise, aracın her dosyanın nerede bittiğini de kendisi bulması gerekir.

### "End-of-central-directory signature not found" hatası ne demek?

Unzip aracı dosyanın sonunu taramış ve `50 4B 05 06` imzasını bulamamıştır. Çoğu zaman indirme yarıda kalmıştır ve dosyanın sonu eksiktir. Dosya hiç ZIP olmayabilir de; örneğin .zip adıyla kaydedilmiş bir HTML hata sayfası olabilir. İlk byte'ların `50 4B` olup olmadığına bakın.

### Yarım kalmış bir ZIP onarılabilir mi?

Çoğu zaman kısmen. Yerel başlığı ve verisi tam olan her dosya, genellikle `50 4B 03 04` taranarak çıkarılabilir ve bu başlıklardan yeni bir dizin yazılabilir. Info-ZIP'te bunun için `zip -FF` vardır. Ortasından kesilen dosya ise kaybolur ya da eksik kalır.

### ZIP, adı ve boyutları neden iki kez saklar?

Bir kez verinin önündeki yerel başlıkta, bir kez de merkezi dizinde saklar. Dizin, listelemeyi ve istenen dosyaya doğrudan gitmeyi hızlandırır; yerel kopya ise dizin kaybolduğunda dosyaları kurtarmayı sağlar. İkisi çelişirse araçlar farklı davranır. Adlar farklıysa Info-ZIP `unzip` uyarı verip dizindeki adı kullanır, Python'ın `zipfile` modülü ise girdiyi okumayı reddeder.
