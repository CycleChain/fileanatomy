---
title: Statik kütüphanenin içi, .a ve .lib byte byte
description: Statik kütüphane, başında sembol tablosu olan bir ar arşividir. Bir fonksiyonu tablodan nesne dosyasına Linux, macOS ve Windows’ta izliyoruz.
date: 2026-12-22
tags: statik kütüphane, ar arşivi, bağlayıcı, sembol tablosu
formats: ar, elf, macho
---

Statik kütüphane, nesne dosyalarıyla dolu bir kutudur. Bağlayıcı kutuyu açar, programın gereksindiği fonksiyonları bulur ve ilgili nesne dosyalarını programa kopyalar. Kutunun kendisi bir Unix `ar` arşividir; [Debian paketini](/tr/blog/inside-a-deb-package/) tutan kapsayıcıyla aynıdır. İlk üyesi sembollerin dizinidir ve her sistem bu dizini kendine göre yazar.

Aşağıdaki byte'lar [ar arşivi sayfasındaki](/tr/ar/) örneklerden alındı. Hepsinde aynı C kodu var: üç nesne dosyasına dağılmış `greet`, `greet_count` adlı bir değişken, `add` ve `multiply`.

## İmza ve başlıklar

`.a` ve `.lib` dosyaları aynı sekiz byte ile başlar: [21 3C 61 72](/tr/magic/21-3c-61-72/) ve dört byte daha, yani `!<arch>` ve bir satır sonu. Ardından üyeler gelir. Her üyenin 60 karakterlik bir metin başlığı ve verisi vardır; verinin boyutu tekse arkasına bir satır sonu eklenir.

Linux örneğinde 0xD2 konumundaki `greet.o` başlığı şöyledir:

```
000000d2: 6772 6565 742e 6f2f 2020 2020 2020 2020  greet.o/        
000000e2: 3020 2020 2020 2020 2020 2020 3020 2020  0           0   
000000f2: 2020 3020 2020 2020 3634 3420 2020 2020    0     644     
00000102: 3933 3620 2020 2020 2020 600a 7f45 4c46  936       `..ELF
```

Sütunlar sırasıyla ad, zaman, sahip, grup, kip ve boyuttur; hepsi ASCII yazılır ve boşlukla doldurulur. `936` onluk tabanda boyuttur, `60 0A` başlığı bitirir. Zaman ve sahip 0'dır, çünkü birçok araç aynı girdi aynı dosyayı versin diye buralara sıfır yazar. Başlığın hemen arkasında nesne dosyası başlar: `7F 45 4C 46`, [ELF](/tr/elf/) imzasıdır.

## Linux'ta sembol tablosu

GNU `ar`, `/` adlı bir üyeyi en başa koyar. Verisi 0x44 konumunda başlar ve içindeki bütün sayılar, little-endian bir bilgisayarda bile big-endian yazılır:

```
00000044: 0000 0004 0000 00d2 0000 00d2 0000 04b6  ................
00000054: 0000 06fa 6772 6565 7400 6772 6565 745f  ....greet.greet_
00000064: 636f 756e 7400 6164 6400 6d75 6c74 6970  count.add.multip
00000074: 6c79 0000                                ly..
```

`00 00 00 04`, dört sembol olduğunu söyler. Ardından dört dosya ofseti, sonra her biri sıfır byte ile biten dört ad gelir. İlk ofset ilk adındır, sonrakiler de aynı sırayı izler:

| Sembol | Ofset | Oradaki üye |
|---|---|---|
| `greet` | 0xD2 | `greet.o` |
| `greet_count` | 0xD2 | `greet.o` |
| `add` | 0x4B6 | `add.o` |
| `multiply` | 0x6FA | `a_member_with_a_long_name.o` |

Ofset, nesne dosyasını ya da içindeki fonksiyonu değil, üyenin başlığını gösterir. `add` fonksiyonuna gereksinen bağlayıcı 0x4B6 konumuna gider, 60 byte okur ve hangi nesne dosyasını alacağını, dosyanın ne kadar uzun olduğunu öğrenir. Fonksiyonun kendisini `add.o` içindeki sembol tablosundan bulur.

32 bitlik ofset 4 GB'ta biter. Daha büyük kütüphaneler, düzeni aynı ama sayıları 64 bitlik olan `/SYM64/` adlı bir üye kullanır.

## 15 karakterden uzun adlar

Ad alanı 16 karakterdir ve GNU `ar` adı bir eğik çizgiyle bitirir. Daha uzun adlar ikinci bir özel üyeye, `//` üyesine gider:

```
000000b4: 615f 6d65 6d62 6572 5f77 6974 685f 615f  a_member_with_a_
000000c4: 6c6f 6e67 5f6e 616d 652e 6f2f 0a0a       long_name.o/..
```

Üçüncü nesne dosyasının 0x6FA konumundaki başlığında `/0` yazar: ad bu tablonun 0. ofsetinde başlar ve eğik çizgide biter.

## Aynı kütüphane macOS'ta

Apple'ın `ar` aracı BSD düzenini izler. macOS örneği şöyle başlar:

```
00000008: 2331 2f32 3020 2020 2020 2020 2020 2020  #1/20           
00000018: 3020 2020 2020 2020 2020 2020 3530 3120  0           501 
00000028: 2020 3230 2020 2020 3130 3036 3434 2020    20    100644  
00000038: 3130 3020 2020 2020 2020 600a 5f5f 2e53  100       `.__.S
00000048: 594d 4445 4620 534f 5254 4544 0000 0000  YMDEF SORTED....
```

Burada uzun ad tablosu yoktur. `#1/20`, verinin ilk 20 byte'ının ad olduğunu söyler; bu ad `__.SYMDEF SORTED` ve dört sıfır byte'tır. 100 olan boyut bu 20 byte'ı da sayar, geriye 80 byte veri kalır:

```
00000058: 2000 0000 1400 0000 7804 0000 0000 0000   .......x.......
00000068: a800 0000 0700 0000 a800 0000 1900 0000  ................
00000078: c006 0000 2800 0000 5f67 7265 6574 005f  ....(..._greet._
00000088: 6772 6565 745f 636f 756e 7400 5f61 6464  greet_count._add
00000098: 005f 6d75 6c74 6970 6c79 0000 0000 0000  ._multiply......
```

Bu sayılar little-endian'dır. `20 00 00 00`, kayıtların byte olarak boyutudur: 32, yani sekiz byte'lık dört kayıt. Her kayıtta iki sayı vardır: adın alttaki metinde başladığı yer ve üye başlığının ofseti. İlk kayıt, 0x14 ve 0x478, `_add` sembolüdür. Tablo ada göre sıralıdır; `SORTED` sözcüğü bunu söyler ve bağlayıcı tabloda ikili arama yapabilir. Adların başındaki alt çizgi `ar` formatından değil, macOS'taki C kuralından gelir.

## Windows'ta iki tablo

Windows `.lib` dosyasında önce eski araçlar için big-endian `/` tablosu, sonra yine `/` adlı ikinci bir üye bulunur. Microsoft bunlara birinci ve ikinci bağlayıcı üyesi (linker member) der. İkincisi little-endian'dır:

```
000000e6: 0300 0000 ac01 0000 4403 0000 c804 0000  ........D.......
000000f6: 0500 0000 0300 0200 0300 0300 0100       ..............
```

Önce üç üye ve ofsetleri gelir: 0x1AC, 0x344 ve 0x4C8. Ardından beş sembol vardır; her birinin üye listesinde 1'den sayılan 16 bitlik bir sıra numarası bulunur. Ada göre ikinci sembol `add`'dir; numarası 2 olduğundan 0x344 konumundaki üyededir. İlk sembol C kodunda geçmez: derleyicinin ayrı bir bölüme koyduğu "hello from greet.o" metnini gösterir.

Bir `.lib`, DLL için içe aktarma kütüphanesi de olabilir. O zaman üyelerin çoğu, bir fonksiyonla bir DLL'in adını veren birkaç on byte'lık kayıtlardır ve dosyada hiç kod bulunmaz. Sayfada bu türün de bir örneği var.

## İnce arşivler

Bir derleme sistemi, bir kez kullanılacak bir kütüphaneye binlerce nesne dosyasını kopyalamak istemeyebilir. İnce (thin) arşiv başka byte'larla başlar:

```
00000000: 213c 7468 696e 3e0a                      !<thin>.
```

İçinde sembol tablosu ve başlıklar vardır, nesne dosyaları yoktur. Adlar `obj/greet.o` gibi yollardır; bağlayıcı dosyaları oradan okur. Örnek 418 byte, aynı nesneleri taşıyan tam kütüphane ise 2.390 byte tutar.

## Kendi kütüphanenize bakın

Terminalde `ar t libfoo.a` üyeleri listeler, `ar x libfoo.a` dışarı çıkarır; GNU ve LLVM araçlarındaki `nm --print-armap libfoo.a` ise sembol tablosunu yazar.

Dosyayı [ar arşivi sayfasında](/tr/ar/) da açabilirsiniz. Sayfa, sembol tablosundaki her kaydın gerçek bir üye başlığını gösterip göstermediğini denetler. İçerik sekmesi nesne dosyalarını listeler; Aç düğmesi birini gösterir: [ELF](/tr/elf/) ve [Mach-O](/tr/macho/) nesnelerini alan alan, Windows kütüphanelerindeki COFF nesnelerini ham byte olarak. Birden çok işlemci için olan bir macOS kütüphanesi Mach-O olarak açılır ve İçerik sekmesinde her işlemci için bir kütüphane bulunur. Hiçbir şey yüklenmez.

## Sık sorulan sorular

### Bağlayıcı neden arşivin dizini olmadığını söylüyor?

Sembol tablosu eksiktir. `ar` aracına tablo yazmaması söylenmiş olabilir; nesne biçimini tanımayan bir araç da tablo oluşturamaz. Kütüphanenin ait olduğu platformun araçlarıyla `ranlib libfoo.a` çalıştırın.

### macOS'tan gelen bir .a dosyasını Linux'ta bağlayabilir miyim?

Hayır. Kapsayıcı, üyeleri listeleyecek kadar benzerdir; ama içindeki nesne dosyaları Mach-O'dur ve Linux bağlayıcısı ELF ister. Kaynağı Linux için yeniden derleyin.

### Rust'ın .rlib dosyası statik kütüphane midir?

Nesne dosyaları taşıyan bir ar arşividir ve aynı şekilde açılır. `lib.rmeta` adlı üye, Rust derleyicisi için meta veri tutar. Düzeni derleyici sürümüyle değiştiğinden `.rlib` başka araçlara verilmek için tasarlanmamıştır.

### Komut satırında kütüphanelerin sırası önemli mi?

Birçok Unix bağlayıcısında önemlidir. Bir kütüphaneden yalnızca o anda gerekeni alırlar; bu yüzden kütüphane, onu kullanan dosyalardan sonra gelir.
