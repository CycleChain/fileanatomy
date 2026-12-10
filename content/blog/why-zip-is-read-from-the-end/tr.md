---
title: ZIP dosyası neden sondan okunur
description: ZIP arşivinin içindekiler tablosu dosyanın en sonunda durur. Bu tercih, kendini açan arşivleri, eklenmiş veriyi ve yarım inmiş bir ZIP'in neden çoğu zaman açılamadığını açıklar.
date: 2026-12-11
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

## Kaydı bulmak

Yorum boşsa kayıt tam olarak son 22 byte'tır. Ancak yorum 65.535 byte'a kadar uzayabilir ve dosyanın başında kayda işaret eden hiçbir şey yoktur. Bu yüzden okuyucu sondan geriye doğru `50 4B 05 06` arar ve en fazla 65.557 byte'a (22 artı en uzun yorum) bakar.

Bu dört byte bazen sıkıştırılmış verinin ya da yorumun içinde tesadüfen geçer. Dikkatli okuyucular, aday kayıttaki dizin ofseti ve boyutunun gerçekten bir `50 4B 01 02` merkezi dizin başlığına denk geldiğini kontrol etmeden ona güvenmez.

## Dizin neden sona kondu

ZIP 1989'da tasarlandı. O yıllarda arşivler çoğunlukla geri saramayan disketlere ve teyplere yazılıyordu. Yazıcı her dosyayı küçük bir yerel başlıkla akıtabiliyor, tüm ofsetleri ancak her dosya yazıldıktan sonra biliyordu. Merkezi dizini de en sonda tek geçişte yazıyordu. Birden çok diske bölünmüş arşivlerdeki disk numarası alanları da aynı sebepten vardır: dizin son diskete düşer.

Akıtmanın bir inceliği daha var. Yazıcı bir dosyanın sıkıştırılmış boyutunu sıkıştırmadan önce bilmiyorsa, genel amaçlı bayrakların 3. bitini açar ve boyutları ile CRC-32'yi dosya verisinden sonra bir veri tanımlayıcıya (data descriptor) yazar. Yerel başlıkta o zaman sıfırlar durur; gerçek boyutlar yalnızca merkezi dizindedir.

## Bunun sonuçları

ZIP'in önündeki veri çoğu okuyucuyu rahatsız etmez. Kendini açan (SFX) bir arşiv, sonuna ZIP eklenmiş bir Windows programıdır: Windows programı dosyanın başından çalıştırır, unzip araçları arşivi sondan bulur. Bazı okuyucular arşivin tamamı kaydırıldığında ofsetleri düzeltir; düz birleştirmeyle yapılmış SFX dosyalarının açılabilmesi bu sayededir.

Ekleme ters yönde de işler. Yeni bir dosya, verisi eski dizinin üzerine yazılıp ardından yeni bir dizin yazılarak eklenebilir; arşivin geri kalanını yeniden yazmak gerekmez.

Yarım kalmış bir indirme ise önce dizini kaybeder. Yalnızca dizine güvenen bir okuyucu hiçbir şey göremez, oysa dosyaların çoğu hâlâ eksiksiz olabilir. Kurtarma araçları bunun yerine baştan `50 4B 03 04` yerel başlıklarını tarar.

## Office dosyaları, APK'ler ve JAR'lar

DOCX, XLSX, PPTX, APK, JAR ve EPUB dosyalarının hepsi, içinde üzerinde anlaşılmış girdi adları olan ZIP arşivleridir. EPUB'ın fazladan bir kuralı vardır: ilk girdisi `mimetype` adlı, sıkıştırılmamış bir dosya olmalıdır. Böylece 30 byte'lık yerel başlık ve addan hemen sonra, 38. ofsetteki byte'lar `application/epub+zip` yazar ve bir araç kitabı dizini okumadan, dosyanın başından tanıyabilir.

[ZIP sayfası](/tr/zip/) yerel başlıkları, merkezi dizini ve bu son kaydı alan alan haritalar; İçindekiler sekmesi de dizinden okunan girdileri listeler.
