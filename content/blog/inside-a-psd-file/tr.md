---
title: PSD dosyasının içi, önce katmanlar en sonda resim
description: PSD 38 42 50 53 ile başlar, beş bölümden oluşur. Katmanlar, PackBits satırları, PSB farkı ve bazı programların neden katman göstermediği.
date: 2026-12-26
tags: PSD, PSB, Photoshop, katman, PackBits
formats: psd
---

PSD, Adobe Photoshop’un çalışma dosyasıdır. Sırası değişmeyen beş bölümü vardır: başlık, renk tablosu, görüntü kaynakları, katmanlar ve tek bir birleşik görüntü. Ortadaki üç bölümün önünde uzunluğu yazar; böylece bir program işine yaramayanı atlayabilir. Bazı görüntüleyicilerin resmi gösterip katmanlardan hiç söz etmemesinin nedeni budur.

Aşağıdaki byte’lar [PSD sayfasındaki](/tr/psd/) örnekten. Örnek 24 × 16 piksel, beş katman kaydı var ve 2.120 byte tutuyor. Yapı, Adobe’nin [Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/) belgesine göre anlatılıyor.

## Başlık: 26 byte

Her PSD [38 42 50 53](/tr/magic/38-42-50-53/) ile, yani `8BPS` metniyle başlar. Ardından gelen başlığın boyu sabittir ve görüntünün ne kadar büyük olduğunu söyler:

```
00000000: 3842 5053 0001 0000 0000 0000 0003 0000  8BPS............
00000010: 0010 0000 0018 0008 0003 0000 0000 0000  ................
```

| Ofset | Boyut | Alan | Örnekte |
| :--- | :--- | :--- | :--- |
| 0 | 4 | İmza | `38 42 50 53`, “8BPS” |
| 4 | 2 | Sürüm | 1 = PSD, 2 = PSB |
| 6 | 6 | Ayrılmış | sıfırlar |
| 12 | 2 | Kanal sayısı | 3 |
| 14 | 4 | Yükseklik | 0x10 = 16 piksel |
| 18 | 4 | Genişlik | 0x18 = 24 piksel |
| 22 | 2 | Kanal başına bit | 8 |
| 24 | 2 | Renk modu | 3 = RGB |

Bütün sayılar [big-endian](/tr/glossary/endianness/) yazılır: en büyük basamağı taşıyan byte önce gelir. Yükseklik genişlikten öncedir; bu sıra kolayca karıştırılır.

26. ofsetteki sonraki dört byte, renk modu verisinin uzunluğudur ve burada 0’dır. Bu bölümü yalnızca iki mod kullanır: dizinli renkli görüntü 256 renklik tablosunu burada tutar ve bu tablo her zaman 768 byte’tır; duotone ise mürekkep ayarlarını buraya yazar.

## Görüntü kaynakları: piksel olmayan her şey

Üçüncü bölüm küçük, numaralı bloklardan oluşur. 0x150 = 336 byte olan uzunluğu 0x1E konumunda yazar:

```
00000020: 0150 3842 494d 03ed 0000 0000 0010 0048  .P8BIM.........H
```

Her blok `8BIM` ile başlar. Ardından bir numara, hemen her zaman boş olan bir ad ve verinin boyutu gelir. Bu bloğun numarası 0x03ED = 1005, yani çözünürlük; verisi 16 byte. İlk değer `00 48 00 00`, inç başına 72 piksel demektir: üst yarısı tamsayı, alt yarısı kesirdir.

Başka numaralar küçük resmi (1036), ICC profilini (1039), Exif (1058) ve XMP (1060) verisini tutar. Aynı bloklar Photoshop’un kaydettiği [JPEG](/tr/jpeg/) ve [TIFF](/tr/tiff/) dosyalarında da bulunur; bu yüzden tek başına `8BIM`, dosyanın PSD olduğunu göstermez.

## Katman kayıtları: ad ve yer var, piksel yok

Katman bölümü 0x172 konumunda başlar. Önce kendi uzunluğunu, sonra katman bilgisinin uzunluğunu, ardından katman sayısını verir:

```
00000170: 0100 0000 05a4 0000 059c 0005 0000 0000  ................
00000180: 0000 0000 0000 0010 0000 0018 0003 0000  ................
00000190: 0000 0042 0001 0000 0042 0002 0000 0042  ...B.....B.....B
000001a0: 3842 494d 6e6f 726d ff00 0800 0000 006c  8BIMnorm.......l
```

Bölüm 0x5A4 = 1.444 byte uzunluğunda ve 5 katman içeriyor. İlk kayıt 0x17C konumunda katmanın kenarlarıyla başlar: üst 0, sol 0, alt 16, sağ 24. Ardından 3 kanal gelir. Her kanalın bir numarası (0 kırmızı, 1 yeşil, 2 mavi) ve verisinin uzunluğu vardır: 0x42 = 66 byte. Sonra karıştırma modu gelir; `norm`, normal demektir. `FF` ise tam opaklıktır.

Sıra en alttaki katmandan en üsttekine doğrudur, yani Katmanlar panelinin tersidir.

Son katman gizli ve yarı saydamdır. Ayarları 0x44E konumundadır:

```
00000440: 0000 001a fffe 0000 001a 3842 494d 6d75  ..........8BIMmu
00000450: 6c20 8000 0a00 0000 0074 0000 0014 0000  l .......t......
```

Karıştırma modu `mul `, yani çoğalt. `80`, 255 üzerinden 128 opaklıktır. Bayraklar `0A` ve değeri 2 olan bit 1’dir. Belirtim bu bite “visible” (görünür) der, ama uygulamada katman gizliyken 1 olur. `FF FE` kanal numarası -2’dir ve katman maskesini gösterir.

## Adlar ve gruplar

Bir katmanın iki adı vardır. Eski ad, bir uzunluk byte’ı ile Unicode içermeyen en çok 255 byte metindir. Asıl adı UTF-16 olarak `luni` bloğu tutar. Örnekteki gizli katmanın adı “Note ☀”; eski ad alanına ise ancak `Note ?` yazılabilmiştir.

Grup, kendine ait bir yapı değildir. Pikseli olmayan iki ek katmandan oluşur ve bunları `lsct` bloğu işaretler. 3 türü grubun gizli alt sınırıdır, 1 açık klasör, 2 kapalı klasördür:

```
000002d0: 494d 6c73 6374 0000 0004 0000 0003 0000  IMlsct..........
```

Üyeler bu ikisinin arasında durur. Bu yüzden örnek, katmanlar panelinde biri grup olan dört satır gösterir, ama beş kaydı vardır.

## Pikseller, her seferinde bir kanal

Son kayıttan sonra bütün katmanların pikselleri aynı sırayla gelir. Her kanal, sıkıştırmayı söyleyen iki byte ile başlar: 0 ham, 1 PackBits, 2 ve 3 ZIP’tir. PackBits verisinin başında her satırın sıkıştırılmış boyutu bulunur; okuyucu böylece istediği satıra atlayabilir.

Dosyanın sonundaki birleşik görüntü de aynı biçimde yazılır. Kırmızı kanalın ilk satırları şöyle:

```
00000770: 0002 0002 0002 0002 0002 0002 e928 e92e  .............(..
00000780: f034 01ff fffc 34f2 3afb fffe 3af2 40fb  .4....4.:...:.@.
```

PackBits’te 128’den büyük bir byte, kendinden sonraki byte’ı yineler; yineleme sayısı 257 eksi değeridir. `E9 28` bu yüzden 24 kez 0x28 demektir: iki byte’a sığan bir gökyüzü satırı. 128’den küçük bir byte ise kopyalar: `01 FF FF`, sonraki iki byte’ı olduğu gibi alır; bunlar sarı güneşe aittir.

Kanal başına 16 ya da 32 bit kullanıldığında Photoshop katmanları, katman bölümünün sonundaki `Lr16` ya da `Lr32` bloğuna koyar.

## Bazı görüntüleyiciler neden yalnızca birleşik görüntüyü gösterir?

Çünkü bu çok daha az iş ister. Görüntüleyici 26 byte’ı okur, üç uzunluğu toplar ve birleşik görüntüye ulaşır. Örnekte 0x176 + 1.444, 0x71A konumuna götürür. Karıştırma modlarını, maskeleri ve efektleri bilmesi gerekmez.

Bunun bedeli, bu görüntünün olmayabilmesidir. Photoshop onu ancak “Uyumluluğu En Üst Düzeye Çıkar” (Maximize Compatibility) seçeneği açıkken doldurur. Kapalıysa 1057 numaralı kaynaktaki bir byte gerçek birleşik görüntü olmadığını söyler ve basit görüntüleyiciler boş bir resim ya da bir yer tutucu gösterir. [PSD sayfasındaki](/tr/psd/) “Gerçek birleşik görüntüsü yok” örneği böyle bir dosyadır.

## PSB: aynı biçim, daha uzun uzunluklar

PSB, eni ya da boyu 30.000 pikseli veya boyutu 2 GB’ı aşan görüntüler içindir. Sürümü 2, sınırı 300.000 pikseldir ve bazı uzunluklar 4 byte’tan 8 byte’a çıkar. Aynı resmin PSB hâlinde katman bölümü şöyle başlar:

```
00000170: 0100 0000 0000 0000 0698 0000 0000 0000  ................
00000180: 068c 0005 0000 0000 0000 0000 0000 0010  ................
```

Kanalların uzunlukları da 8 byte, sıkıştırılmış satırların boyutları ise 2 yerine 4 byte tutar. Sürüme bakmayan bir program buradan sonrasını yanlış okur.

## Sık sorulan sorular

### Photoshop olmadan PSD katmanlarını görebilir miyim?

Evet. [PSD sayfası](/tr/psd/) her katmanı adı, yeri, karıştırma modu, maskesi ve kanallarıyla listeler. Hiçbir şey yüklenmez. Katmanları düzenlemek için GIMP ya da Krita gibi bir program kullanın.

### .psd uzantısını .psb yapmak dönüştürmek için yeterli mi?

Hayır. Sürüm ve birçok uzunluk alanının boyu farklıdır. Dosyayı Photoshop’ta açıp büyük belge biçimi olarak kaydedin.

### Gizli katmanlar dosyaya kaydedilir mi?

Evet, bütün pikselleriyle. PSD’yi alan herkes onları yeniden görünür yapabilir. Resmi paylaşmadan önce bu katmanları silin ya da PNG olarak dışa aktarın.

### Katman sayısı neden Katmanlar paneliyle uyuşmuyor?

Her grup iki kez sayılır: bir kez klasör, bir kez de gizli alt sınırı için. Sayı negatif de olabilir. O zaman birleşik görüntünün ilk alfa kanalı saydamlığını tutar; katman sayısı, eksi işareti atılınca kalan sayıdır.
