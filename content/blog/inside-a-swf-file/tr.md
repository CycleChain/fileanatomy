---
title: SWF dosyasının içi: bir Flash filmi nasıl saklanır
description: Küçük bir SWF dosyasını elle okuyoruz: FWS, CWS ve ZWS, bitlere sığdırılmış sahne boyutu, 10 bit kodlu etiketler, kareler, ActionScript ve içindekiler.
date: 2026-12-29
tags: swf, flash, actionscript, zlib, lzma
formats: swf, flv
---

Adobe, Flash Player’ı [31 Aralık 2020’de](https://www.adobe.com/products/flashplayer/end-of-life.html) sonlandırdı ve tarayıcılar SWF dosyalarını artık çalıştırmıyor. Dosyalar ise duruyor: eski oyunlar, ders içerikleri, reklamlar. Biçimin belgesi var ve büyük bölümü oynatıcı olmadan okunabilir.

Örnek bu site için byte byte yazıldı. 1.491 byte uzunluğundadır; iki karesinde bir şekil, bir JPEG, bir MP3 sesi, bir sprite ve tek satır ActionScript vardır. Başlangıcı şöyle:

```
00000000: 4657 5308 d305 0000 6800 1900 0004 b000  FWS.....h.......
00000010: 000c 0200 4411 1000 0000 7f13 c600 0000  ....D...........
00000020: 3c72 6466 3a52 4446 2078 6d6c 6e73 3a72  <rdf:RDF xmlns:r
```

## Tek biçim, üç imza

[`46 57 53`](/tr/magic/46-57-53/) “FWS”dir, yani sıkıştırılmamış film. `08` sürüm, `D3 05 00 00` ise dosyanın uzunluğudur: 0x5D3, yani 1.491, [little-endian](/tr/glossary/endianness/) olarak.

Bu 8 byte hiçbir zaman sıkıştırılmaz. Ardından gelenler sıkıştırılmış olabilir:

| İmza | 8 ofsetinden sonraki veri | Geldiği sürüm |
|---|---|---|
| FWS | sıkıştırılmamış | 1 |
| [CWS](/tr/magic/#43-57-53) | zlib | 6 |
| [ZWS](/tr/magic/#5a-57-53) | LZMA | 13 |

Aynı filmin zlib ile sıkıştırılmış hâli, [SWF sayfasındaki](/tr/swf/) “zlib (CWS)” ön ayarıdır:

```
00000000: 4357 5308 d305 0000 78da 6554 0950 5357  CWS.....x.eT.PSW
```

Dosya yalnızca 1.379 byte olduğu hâlde uzunluk yine 1.491 diyor. Bu, açıldıktan sonraki uzunluktur. `78 DA` bir [zlib](/tr/glossary/zlib/) akışının başıdır. Akışı açın, ilk 8 byte’ı önüne koyun, C’yi F yapın: sıkıştırılmamış film geri gelir.

ZWS’de verinin önünde 9 byte daha vardır:

```
00000000: 5a57 530e 1a01 0000 e700 0000 5d00 0001  ZWS.........]...
00000010: 0000 37ff fd88 1be6 801d bdf4 04b9 49c4  ..7...........I.
```

`E7 00 00 00` sıkıştırılmış verinin uzunluğudur, 231 byte. `5D 00 00 01 00` LZMA ayarları ve 65.536 byte’lık sözlük boyutudur. Bir [.lzma dosyası](/tr/lzma/) da aynı beş ayar byte’ıyla başlar, ama ardında 8 byte’lık bir uzunluk taşır. SWF belirtimi LZMA’nın adını anar, bu düzeni ise anlatmaz.

## Sahne boyutu bitlere sığdırılır

Film 0x08’de boyutunu bir dikdörtgen olarak verir ve bunun için tam byte’lar kullanmaz. `68` bit olarak 01101 000’dır. İlk beş bit 13’tür: ardından gelen dört sayının her biri 13 bittir. Bunlar 0, 3200, 0 ve 2400’dür.

Birim twip’tir, yani pikselin yirmide biri. 3200 / 20 = 160 ve 2400 / 20 = 120; sahne 160 × 120 pikseldir. 5 + 4 × 13 = 57 bit eder, sekizinci byte’ın kalanı boş durur.

0x10’daki `00 0C` kare hızıdır; kesir ilk byte’ta, tam sayı ikincidedir: saniyede 12,0. `02 00` kare sayısıdır.

## Etiketler: 10 bit kod, 6 bit uzunluk

Başlıktan sonra yalnızca etiketler vardır. 0x14’teki `44 11`, 0x1144 sayısıdır. Yüksek 10 biti 69, yani FileAttributes’ın kodu; düşük 6 biti 4, yani uzunluktur.

Altı bit 63’e kadar sayar ve 63’ün kendisi, uzunluğun sığmadığı anlamına gelir. Sonraki etiket `7F 13`, kod 77, yani Metadata’dır ve düşük bitlerinde 63 vardır. Gerçek uzunluk ardından 32 bitlik sayı olarak gelir: `C6 00 00 00`, 198 byte XML.

Bir kodu tanımayan okuyucu da etiketi atlayabilir, çünkü uzunluk her zaman oradadır. FileAttributes’ın dört byte’ı da bitlerden oluşur. Bakılacak olan 3. bittir: açıksa film ActionScript 3 çalıştırır. Burada yalnızca meta veriyi haber veren 4. bit açıktır.

```
000000e0: 3a52 4446 3e00 4302 f4f1 eac6 0a73 7461  :RDF>.C......sta
000000f0: 7274 009d 0001 0060 0025 8000 1900 0100  rt.....`.%......
```

0xE6’daki `43 02`, 3 byte’lık kod 9’dur: arka plan rengi #F4F1EA. `C6 0A` kod 43, yani kare etiketidir: “start”.

## Tanımla, yerleştir, göster

Film bir sözlük ve bir sahneyle çalışır. Adı Define ile başlayan etiketler, sözlüğe bir numarayla nesne koyar: burada şekil 1, JPEG 2, ses 3, sprite 4’tür. Henüz görünen bir şey yoktur.

PlaceObject etiketleri bir numarayı sahneye, belirli bir derinliğe koyar. ShowFrame orada olanı çizer. Sonraki kare aynı sahneyle başlar ve etiketleri yalnızca değişeni söyler. Örneğin sonu şöyle:

```
000005a0: 7800 2503 8320 0068 7474 7073 3a2f 2f66  x.%.. .https://f
000005b0: 696c 6561 6e61 746f 6d79 2e63 6f6d 2f00  ileanatomy.com/.
000005c0: 5f62 6c61 6e6b 0007 0040 0002 0701 0040  _blank...@.....@
000005d0: 0000 00                                  ...
```

- 0x5C9’daki `40 00`, uzunluğu 0 olan kod 1’dir: ShowFrame, yani 1. karenin sonu.
- `02 07` kod 28, yani RemoveObject2’dir ve 1. derinlikte duranı kaldırır.
- `40 00` 2. kareyi bitirir, `00 00` yani End etiketi filmi kapatır.

## ActionScript

0x5A2’deki `25 03` etiketi kod 12, yani DoAction’dır ve 37 byte [bytecode](/tr/glossary/bytecode/) taşır. `83`, GetURL komutudur. 80 ve üstü komutların 16 bitlik uzunluğu vardır, burada `20 00`; ardından 32 byte işlenen gelir: adres ve pencere, sıfır byte’ıyla biten iki dize. `07` Stop’tur ve işlenen istemez. `00` listeyi bitirir.

Yani eski bir reklamın bağlantıları byte’larından okunabilir. ActionScript 3 ile yapılmış filmlerde kod, daha yeni bir sanal makinenin biçimiyle DoABC etiketlerinde durur; adlar ve adresler onun dize tablosundadır.

## İçindeki resimler ve sesler

Örnekteki JPEG, bir etiketin içinde duran tam bir JPEG dosyasıdır. Ses, 9 byte ayardan sonra gelen MP3 çerçeveleridir. [SWF sayfasındaki](/tr/swf/) İçerik sekmesi ikisini de listeler; her biri kendi başına bir dosya olarak açılır. CWS ya da ZWS dosyasında önce açılmış filmi gösterir. Onu açınca içindeki resimler, sesler ve gömülü dosyalar listelenir.

İki şeyin kendi dosya biçimi yoktur. Şekiller birer kenar listesidir; DefineBitsLossless resimleri ise çevresinde PNG olmayan, zlib ile sıkıştırılmış piksellerdir. Sayfa bunların byte’larını haritalar, dönüştürmez. JPEXS Free Flash Decompiler gibi bir çözücü onları dışa aktarır.

## Sık sorulan sorular

### SWF dosyasını hâlâ oynatabilir miyim?

Evet, bir öykünücüyle. [Ruffle](https://ruffle.rs/) açık kaynaklıdır ve birçok filmi tarayıcıda ya da program olarak çalıştırır. ActionScript 3 desteği eski sürümlerinkinden daha yenidir; bu yüzden bazı filmler henüz çalışmaz.

### Bilinmeyen bir SWF dosyasını açmak güvenli mi?

SWF dosyası bir program içerir ve Flash Player’ın eski sürümlerinde çok sayıda güvenlik açığı vardı. Bunun için eski bir oynatıcı kurmayın. Dosyayı bu sayfanın yaptığı gibi okumak, kodunu çalıştırmaz.

### SWF dosyasını videoya nasıl çeviririm?

Tek bir uzun zaman çizgisinden oluşan film Ruffle’da oynatılıp kaydedilebilir. Oyunlar ve menüler tıklamaya yanıt verir; onlarda tek bir video yoktur. SWF yalnızca bir [FLV dosyası](/tr/blog/inside-an-flv-file/) gösteriyorsa onu çevirmek daha kolaydır.

### Başlıktaki uzunluk neden dosyamdan büyük?

CWS ya da ZWS dosyasında bu olağandır, çünkü uzunluk açılmış filmi sayar. FWS dosyasında ise sonunun eksik olduğunu gösterir.
