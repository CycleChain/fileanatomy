---
title: Bir COFF nesne dosyasının içi, EXE’den önceki .obj
description: Windows .obj dosyası, adresleri boş makine kodu taşır. Bir adresi yeniden konumlama, sembol ve string tablolarında adım adım izliyoruz.
date: 2026-12-24
tags: COFF, nesne dosyası, bağlayıcı, yeniden konumlama, sembol tablosu
formats: coff
---

Windows için çalışan bir derleyici program yazmaz. Her kaynak dosya için bir nesne dosyası yazar; bunları daha sonra bağlayıcı birleştirir. Nesne dosyasının uzantısı `.obj`, biçimi ise COFF’tur (Common Object File Format). Aynı başlıklar her [EXE ve DLL](/tr/pe/) dosyasının içinde de yaşar.

Bu uzantının ikinci bir anlamı daha var: [Wavefront OBJ](/tr/obj/) dosyası, okunur metin olarak yazılmış bir 3D modeldir. Bu yazı ikili olan derlenmiş türü anlatıyor.

Aşağıdaki byte’lar [COFF nesne dosyası sayfasındaki](/tr/coff/) örnekten. Örnek 777 byte ve clang onu şu C kodundan üretti:

```
#pragma comment(lib, "user32")
extern int print_number(const char *label, int value);
const char label[] = "area";
int count;
int area(int width, int height) { count++; … }
int show_area_of_room(void) { return print_number(label, area(4, 5)); }
```

## İmza yok, yalnızca makine türü

Çoğu biçim, kendi adını söyleyen byte’larla başlar. Sıradan bir COFF nesnesi ise işlemciyle başlar:

```
00000000: 6486 0600 0000 0000 7001 0000 1400 0000  d.......p.......
00000010: 0000 0000 2e74 6578 7400 0000 0000 0000  .....text.......
```

Bütün sayılar little-endian. `64 86`, 0x8664 demektir ve x64’ü gösterir. 32 bit x86 için `4C 01`, ARM64 için `64 AA` olurdu. Ardından 6 bölüm, 0 olan zaman, 0x170 konumundaki sembol tablosu ve 0x14 = 20 sembol kaydı gelir. 20 byte’lık başlığın son dört byte’ı isteğe bağlı başlığın boyutu ile bayraklardır; ikisi de 0. Programda burada isteğe bağlı bir başlık bulunur, nesnede bulunmaz.

Bir dosyayı tanımak için iki byte çok azdır. Bu yüzden site, bölüm tablosunun ve gösterdiği her şeyin dosyaya sığıp sığmadığını da denetler.

## Altı bölüm

Bölüm tablosu hemen ardından gelir; her bölüm için 40 byte vardır. İlki 0x14 konumunda `.text` adıyla başlar:

```
00000020: 0000 0000 2700 0000 0401 0000 2b01 0000  ....'.......+...
00000030: 0000 0000 0400 0000 2000 5060 2e64 6174  ........ .P`.dat
```

Bölümün 0x104 konumunda 0x27 = 39 byte’ı var. Yeniden konumlamaları 0x12B konumunda ve sayıları 4. `20 00 50 60` bayrakları şunu söyler: kod, okunabilir ve çalıştırılabilir, 16 byte’a hizalı.

Altıncı bölümün adı 8 byte’a sığmaz. 0xDC konumundaki ad alanında `/35` metni durur; bu, string tablosunda `.llvm_addrsig` adının bulunduğu ofsettir.

## Boşlukları olan kod

`.text` bölümünün tamamı ve yeniden konumlamalarının başı şöyle:

```
00000100: 0008 1000 ff05 0000 0000 89c8 0faf c2c3  ................
00000110: 0f1f 4000 ff05 0000 0000 488d 0d00 0000  ..@.......H.....
00000120: 00ba 1400 0000 e900 0000 0002 0000 000e  ................
00000130: 0000 0004 0012 0000 000e 0000 0004 0019  ................
```

`area` fonksiyonu 0x104 konumunda başlar. `FF 05`, bellekteki bir sayıya 1 ekleyen komuttur; sonraki dört byte `count` değişkeninin yerini söylemelidir. Hepsi sıfır, çünkü derleyici bu yeri bilmez. Her değişkenin nereye konacağına bağlayıcı karar verir.

İkinci fonksiyon 0x114 konumunda başlar. `area` fonksiyonunu hiç çağırmaz: derleyici 4 × 5 = 20 sonucunu hesaplamış ve `14 00 00 00` değerini kendisi yazmıştır. Fonksiyon `E9` ile, yani `print_number` fonksiyonuna bir atlamayla biter; uzaklık burada da sıfırdır.

## Bir yeniden konumlama, bir sembol

Boşlukların listesi 0x12B konumunda başlar. Her kayıt 10 byte’tır: `02 00 00 00`, `0E 00 00 00`, `04 00`. Sözle: bölümün 2 ofsetine 14 numaralı sembolün adresini 4 numaralı biçimde yaz. x64’te bu biçim `REL32`, yani dört byte’ın bittiği yerden hedefe olan uzaklıktır.

Bir sembol kaydı 18 byte olduğundan 14 numaralı sembol 0x170 + 14 × 18 = 0x26C konumundadır:

```
00000260: 0000 0000 0000 0100 2000 0200 636f 756e  ........ ...coun
00000270: 7400 0000 0000 0000 0300 0000 0200 0000  t...............
```

Adı `count`, değeri 0, bölüm numarası 3. 3. bölüm `.bss`’tir; boyutu 4 byte’tır ve dosyada verisi yoktur. Saklama sınıfı 2, dış sembol demektir: bu değişkeni başka nesneler de kullanabilir.

Son yeniden konumlama 17 numaralı sembole, `print_number` adına götürür. Bölüm numarası 0 olduğuna göre bu dosyada değildir. Bağlayıcı onu başka bir nesnede ya da kütüphanede adıyla aramak zorundadır. Bulamazsa çözülmemiş dış sembol (unresolved external symbol) hatası verir.

## Başka kayıtlara ait kayıtlar

Tablo 20 sembol olduğunu söyler, ama yalnızca 13 ad vardır. Kalan yedisi yardımcı kayıttır. `.text` adından sonraki kayıt, boyutu ve yeniden konumlama sayısını yineler, bir de sağlama ekler:

```
00000170: 2e74 6578 7400 0000 0000 0000 0100 0000  .text...........
00000180: 0301 2700 0000 0400 0000 1daa fd76 0100  ..'..........v..
```

`1D AA FD 76`, 39 byte’lık kodun CRC-32 değeridir; hesap 0 ile başlar ve sonuç ters çevrilmez. Sayfa bu değeri yeniden hesaplar ve farklıysa gösterir. Bu kayıtlar C++’ın gerek duyduğu COMDAT bölümlerini de işaretler: bir inline fonksiyon birçok nesnede bulunabilir, bağlayıcı tek kopya tutar.

## String tablosu ve bağlayıcıya bir not

8 karakterden uzun adlar, son sembolün hemen ardında, 0x2D8 konumundaki string tablosundadır:

```
000002d0: 0000 0000 0000 0000 3100 0000 7072 696e  ........1...prin
000002e0: 745f 6e75 6d62 6572 0073 686f 775f 6172  t_number.show_ar
```

0x31 = 49 byte olan boyut, kendi dört byte’ını da sayar. İlk ad bu yüzden 4 ofsetindedir.

Bölümlerden biri program için değildir. 0x158 konumundaki `.drectve`, `#pragma` satırından gelen `/DEFAULTLIB:user32.lib` metnini tutar. Bağlayıcı onu komut satırındaki bir seçenek gibi okur.

## 00 00 FF FF ile başlayan nesneler

Bazı nesnelerin sabit bir başlangıcı vardır. [00 00 FF FF](/tr/magic/#00-00-ff-ff), makine türünün ve bölüm sayısının yerini alır. Sürüm 0 ise bu bir içe aktarma kaydıdır: 20 byte ve iki ad, bir fonksiyonun hangi DLL’de olduğunu söyler. İçe aktarma kütüphaneleri çoğunlukla bunlardan oluşur. `/bigobj` ile ise bölümleri 32 bitle sayan daha uzun bir başlık gelir.

`.lib` dosyası [böyle nesnelerin durduğu bir kutudur](/tr/blog/inside-a-static-library/). Onu [ar arşivi sayfasında](/tr/ar/) açın; her üyesi COFF olarak açılır.

## Sık sorulan sorular

### .obj dosyası bir program mıdır?

Hayır. Programın, adresleri henüz eksik olan bir parçasıdır. Bağlayıcı bir ya da daha çok nesneyi EXE ya da DLL’e dönüştürür.

### COFF .obj dosyasını 3D modelden nasıl ayırırım?

İlk byte’lara bakın. Wavefront modeli `v 1.0 0.0 0.0` gibi satırlardan oluşan bir metindir. x64 için bir COFF nesnesi `64 86` ile başlar.

### .obj dosyasındaki fonksiyonları görebilir miyim?

Evet. Adları sembol tablosundadır. [COFF nesne dosyası sayfasında](/tr/coff/) Disassembly paneli x86 ve ARM64 kodunu, çağrılan fonksiyonların adlarıyla birlikte gösterir. Hiçbir şey yüklenmez.

### .obj dosyası onu kimin ürettiğini gösterir mi?

Gösterebilir. Birçok nesne kaynak dosyanın adını tutar; hata ayıklama bilgisi tam klasör yollarını da içerebilir. Microsoft derleyicisinin nesnelerinde ayrıca aracın ürün ve derleme numarasını taşıyan `@comp.id` sembolü bulunur.
