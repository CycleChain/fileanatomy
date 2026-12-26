---
title: Bir STL dosyasının içi, ikili ve ASCII, byte byte
description: Binary (ikili) STL: 80 byte’lık başlık, bir sayı ve üçgen başına 50 byte. Bir örneği okuyor, ASCII ile karşılaştırıyor, birimin neden olmadığına bakıyoruz.
date: 2026-12-26
tags: STL, 3D model, 3D baskı, üçgen ağ, ikili STL, ASCII STL
formats: stl
---

STL dosyası bir üçgen listesidir, fazlası pek yoktur. İkili (binary) biçimde 80 byte’lık bir başlık, 4 byte’lık bir sayı ve her üçgen için 50 byte bulunur. ASCII biçimi aynı sayıları metin olarak yazar. İkisi de bir uzunluğun milimetre mi inç mi olduğunu söylemez.

Biçimi 1980’lerin sonunda 3D Systems, stereolitografi makineleri için hazırladı; 3D baskı onu bugün de kullanıyor. Buradaki kurallar, 3D Systems’in 1989 tarihli belirtimine dayanan [fabbers.com açıklamasından](http://www.fabbers.com/tech/STL_Format) alındı.

Aşağıdaki byte’lar [STL sayfasındaki](/tr/stl/) örnekten. Örnek, 8 üçgenden oluşan bir kamadır: uzunluğu 30, derinliği 20, yüksekliği 15. Dosya 484 byte.

## Başlık serbest metindir

İlk 80 byte herhangi bir şey içerebilir. Programlar buraya çoğu zaman kendi adını yazar:

```
00000000: 5765 6467 6520 3330 2078 2032 3020 7820  Wedge 30 x 20 x 
00000010: 3135 2c20 6d61 6465 2066 6f72 2046 696c  15, made for Fil
00000020: 6520 416e 6174 6f6d 7900 0000 0000 0000  e Anatomy.......
```

İmza yoktur. Bu byte’lardaki hiçbir şey dosyanın STL olduğunu söylemez; okuyucular onları atlar. Yapının tamamı tek bir tabloya sığar:

| Ofset | Boyut | Alan |
| :--- | :--- | :--- |
| 0 | 80 | Başlık, herhangi bir metin |
| 80 | 4 | Üçgen sayısı, işaretsiz 32 bit |
| 84 | 12 | Üçgen 1: normal (x, y, z) |
| 96 | 12 | Üçgen 1: köşe 1 |
| 108 | 12 | Üçgen 1: köşe 2 |
| 120 | 12 | Üçgen 1: köşe 3 |
| 132 | 2 | Üçgen 1: öznitelik byte sayısı |
| 134 | 50 | Üçgen 2, sonrakiler de aynı biçimde |

Her koordinat 32 bitlik bir kayan noktalı sayıdır (float). Uygulamada bütün sayılar [little-endian](/tr/glossary/endianness/) yazılır.

## Tek denetim üçgen sayısıdır

Sayı 80. ofsette, yani 0x50 konumunda durur:

```
00000050: 0800 0000 0000 0000 0000 0000 0000 80bf  ................
```

`08 00 00 00`, 8 demektir. Dosyanın olması gereken boyut bundan çıkar: 84 + 50 × 8 = 484 byte. Örneğin boyutu da budur, demek ki dosya tamdır.

Bu hesap, olmayan imzanın işini de görür. Başka bir dosyada 80. ofsetteki dört byte’ın dosya boyutunu tutturması neredeyse hiç görülmez. Bu site ikili STL’yi böyle tanır. Dosya kesildiği ya da sonuna byte eklendiği için boyut uymuyorsa ilk üçgenlere bakar: normalleri köşelerinden çıkmalıdır.

## Bir üçgen, 50 byte

Yedinci üçgen, eğimli yüzün yarısıdır. 84 + 6 × 50 = 384, yani 0x180 konumunda başlar:

```
00000180: 2ef9 e43e 0000 0000 2ef9 643f 0000 2042  ...>......d?.. B
00000190: 0000 2041 0000 2041 0000 2042 0000 f041  .. A.. A.. B...A
000001a0: 0000 2041 0000 2041 0000 f041 0000 c841  .. A.. A...A...A
000001b0: 0000 2ef9 e43e 0000 0000 2ef9 643f 0000  .....>......d?..
```

İlk 12 byte normaldir: `2E F9 E4 3E` 0,447214 eder; ardından 0 ve 0,894427 olan `2E F9 64 3F` gelir. Bu vektör yukarıya ve yana, kamadan dışarıya bakar. Uzunluğu, biçimin istediği gibi 1’dir.

Sonra köşeler gelir: (40, 10, 10), (40, 30, 10) ve (10, 30, 25). `00 00 20 42` değeri 40, `00 00 C8 41` ise 25’tir. 0x1B0 konumundaki son iki byte, yani `00 00`, öznitelik byte sayısıdır. 0x1B2 konumunda sonraki üçgen aynı normalle başlar, çünkü aynı yüzün öteki yarısıdır.

## Dışarısı iki kez söylenir

Normal, katının dışına bakar. Köşelerin sırası da aynı şeyi söyler: dışarıdan bakınca saat yönünün tersine dizilirler. İkisi uyuşmalıdır, ama uyuşmadıkları dosyalar da vardır.

Hangisine inanılacağı programdan programa değişir. Bazıları saklanan normali kullanır, bazıları onu köşelerden hesaplar. Birçok program 0, 0, 0 yazar ve işi okuyucuya bırakır. [STL sayfası](/tr/stl/) her üçgende ikisini karşılaştırır ve uyuşmayanları gösterir.

Belirtimde iki kural daha var. Komşu üçgenler iki köşeyi paylaşmalıdır; yani hiçbir köşe başka bir üçgenin kenarının ortasına düşmemelidir. Bütün koordinatlar da pozitif olmalıdır. Bugün birçok program negatif koordinat yazar ve okuyucular bunu kabul eder.

## Aynı kama, metin olarak

ASCII STL, `solid` sözcüğü ve bir adla başlar:

```
00000000: 736f 6c69 6420 7765 6467 650a 2020 6661  solid wedge.  fa
00000010: 6365 7420 6e6f 726d 616c 2030 2030 202d  cet normal 0 0 -
```

Bir üçgen yedi satır tutar:

```
facet normal 0 0 -1
  outer loop
    vertex 10 10 10
    vertex 10 30 10
    vertex 40 30 10
  endloop
endfacet
```

Dosya `endsolid wedge` ile biter. Sayı yazılmadığından okuyucu kaç üçgen olduğunu ancak sonda öğrenir. Sayıları kısa olduğu hâlde bu sürüm 1.060 byte’tır, ikilinin iki katından fazla.

## “solid” dosyanın metin olduğunu kanıtlamaz

Bazı programlar ikili başlığı da `solid` sözcüğüyle başlatır. Sayfadaki başka bir örnek:

```
00000000: 736f 6c69 6420 7765 6467 6500 0000 0000  solid wedge.....
00000050: 0800 0000 0000 0000 0000 0000 0000 80bf  ................
```

İlk sözcüğe güvenen bir okuyucu bunu metin gibi okumaya çalışır ve hiç üçgen bulamaz. Soruyu boyut denetimi çözer: dosya 484 byte, sayı 8; demek ki ikilidir.

## İki boş byte’ta iki renk düzeni

Standart STL’de renk yoktur ve öznitelik byte sayısı sıfır olmalıdır. Bazı programlar bu iki byte’ı kırmızı, yeşil ve mavi için beşer bitlik bir renge ayırır. Birbiriyle çelişen iki düzen vardır:

| | VisCAM, SolidView | Materialise Magics |
| :--- | :--- | :--- |
| En düşük 5 bit | mavi | kırmızı |
| Ortadaki 5 bit | yeşil | yeşil |
| Sonraki 5 bit | kırmızı | mavi |
| Bit 15 açıksa | renk geçerli | bütün nesnenin rengini kullan |
| Başlık | özel bir şey yok | `COLOR=` ve dört byte |

Aynı turuncu bir örnekte `00 FE`, ötekinde `1F 02` olarak yazılıdır. İkisini yalnızca başlıktaki `COLOR=` ayırt eder.

## STL dosyaları neden büyüktür

STL’de paylaşılan köşelerin listesi yoktur. Her üçgen üç köşesinin kendi kopyasını taşır. Kamanın 6 köşesi vardır, ama dosyada 24 köşe yazılıdır. Büyük ve kapalı bir ağda bir köşe ortalama altı kadar üçgene aittir, yani altı kez kadar yazılır.

STL yalnızca düz üçgen bilir; bu yüzden pürüzsüz bir yüzey için çok sayıda üçgen gerekir. Bir milyon üçgen 84 + 50.000.000 byte, yaklaşık 50 MB tutar. Daha kaba bir dışa aktarma dosyayı küçültür.

## Birim saklanmaz

Kamanın uzunluğu 30’dur, ama dosya bunun 30 ne olduğunu söylemez. CAD programı inç yazar, dilimleyici milimetre okursa parça 25,4 kat küçük çıkar. Burada sınırlayıcı kutu işe yarar: onu beklediğiniz boyutla karşılaştırın ve modeli ölçekleyin.

## Sık sorulan sorular

### Bir STL dosyasında birden çok parça olabilir mi?

ASCII dosyada art arda birkaç `solid` … `endsolid` bloğu bulunabilir, ama her program ilkinden sonrasını okumaz. İkili dosyada adsız, tek bir üçgen listesi vardır.

### Bir STL dosyasında kaç üçgen olduğunu nasıl bulurum?

İkili dosyada boyuttan 84 çıkarıp 50’ye bölün. 80. ofsetteki sayı da aynı olmalıdır. [STL sayfası](/tr/stl/) sayıyı iki biçim için de gösterir ve hiçbir şey yüklenmez.

### STL mi, OBJ mi, 3MF mi kullanmalıyım?

Tek bir parçanın şekli için STL yeter. [OBJ](/tr/obj/) köşeleri yüzler arasında paylaşır ve malzeme adı verebilir. 3MF birimi ve renkleri de saklar; böylece ölçek sorunu ortadan kalkar.
