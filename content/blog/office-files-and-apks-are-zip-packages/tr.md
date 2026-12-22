---
title: Office dosyaları ve APK'lar ZIP paketidir, byte byte
description: XLSX, PPTX ve APK dosyaları PK 03 04 ile başlar; dosyanın çalışma kitabı, sunum ya da Android uygulaması olduğunu ZIP içindeki kayıt adları belirler.
date: 2026-12-11
updated: 2026-12-22
tags: zip, xlsx, pptx, apk, office open xml, android, imzalama
formats: xlsx, pptx, apk, docx, zip
---

Bir Excel çalışma kitabı, bir PowerPoint sunumu ve bir Android uygulaması aynı dört byte ile başlar: `50 4B 03 04`, yani [ZIP yerel dosya başlığı imzası](/tr/magic/50-4b-03-04/). Üç biçimin hiçbirinin kendine ait bir sihirli sayısı yoktur. Okuyucu onları arşivin içinde saklanan dosyaların adlarından ayırt eder.

Bu yazıda sitedeki üç örneği açıyoruz: 4.889 byte'lık bir [XLSX çalışma kitabı](/tr/xlsx/), 28.201 byte'lık bir [PPTX sunumu](/tr/pptx/) ve 8.580 byte'lık bir [APK](/tr/apk/). Aşağıdaki her hex satırı bu dosyalardan alındı.

## Aynı ilk 30 byte

PowerPoint örneğinin başı şöyle:

```
00000000: 504b 0304 1400 0000 0800 0000 215c c6af  PK..........!\..
00000010: c467 b401 0000 ba0c 0000 1300 0000 5b43  .g............[C
00000020: 6f6e 7465 6e74 5f54 7970 6573 5d2e 786d  ontent_Types].xm
00000030: 6ccd 97c9 4ec3 3010 86ef 3c45 944b 0ea8  l...N.0...<E.K..
```

Bu, sıradan bir [yerel dosya başlığıdır](/tr/glossary/local-file-header/); bir [ZIP arşivinde](/tr/zip/) her kaydın önünde bulunan yapı. Tüm sayılar little-endian'dır:

| Ofset | Boyut | Alan | Buradaki değer |
|---|---|---|---|
| 0 | 4 | İmza | `PK 03 04` |
| 4 | 2 | Gereken sürüm | `14 00`, sürüm 2.0 |
| 6 | 2 | Bayraklar | `0` |
| 8 | 2 | Sıkıştırma yöntemi | `8`, [DEFLATE](/tr/glossary/deflate/) |
| 10 | 2 | Saat (DOS) | `00:00:00` |
| 12 | 2 | Tarih (DOS) | `21 5C`, 2026-01-01 |
| 14 | 4 | CRC-32 | `0x67C4AFC6` |
| 18 | 4 | Sıkıştırılmış boyut | 436 byte |
| 22 | 4 | Sıkıştırılmamış boyut | 3.258 byte |
| 26 | 2 | Ad uzunluğu | 19 byte |
| 28 | 2 | Ek alan uzunluğu | 0 |
| 30 | 19 | Ad | `[Content_Types].xml` |

XLSX örneği 14. ofsete kadar bununla byte byte aynıdır.

## [Content_Types].xml bir Office paketini işaretler

Office Open XML (ECMA-376, ISO/IEC 29500), Open Packaging Conventions üzerine kuruludur. Her paket, arşivin kökünde `[Content_Types].xml` adlı bir akış taşımak zorundadır. Bu akış kendisi bir parça değildir; her parçayı bir MIME türüne eşler: ya uzantıya göre (`Default`) ya da tam parça adına göre (`Override`).

Belirtim kayıtların sırasını sabitlemez. PPTX örneği `[Content_Types].xml` dosyasını ilk sırada, 0. ofsette tutar. XLSX örneği ise onu dokuz kaydın sonuncusu olarak, 3.963. ofsette (merkezi dizinde `0xF7B`) tutar. İkisi de geçerlidir; bu yüzden okuyucu ilk kaydın adına güvenemez.

Bu site bu nedenle [merkezi dizini](/tr/glossary/central-directory/) okur ve iki şeyi denetler: `[Content_Types].xml` var mı ve bir kayıt bilinen bir klasörle başlıyor mu. Biçimi klasör belirler:

| Klasör | Biçim | Ana parça |
|---|---|---|
| `word/` | [DOCX](/tr/docx/) | `word/document.xml` |
| `xl/` | XLSX | `xl/workbook.xml` |
| `ppt/` | PPTX | `ppt/presentation.xml` |

Ardından `_rels/.rels`, ana parçayı `officeDocument` türünde bir ilişkiyle adlandırır.

## Çalışma kitabının içi

XLSX örneğinde çalışma kitabı parçası 3.385. ofsette başlar:

```
00000d39: 504b 0304 1400 0000 0800 0000 215c 1aba  PK..........!\..
00000d49: 1bab 3001 0000 2302 0000 0f00 0000 786c  ..0...#.......xl
00000d59: 2f77 6f72 6b62 6f6f 6b2e 786d 6c8d 51d1  /workbook.xml.Q.
```

Ad 15 byte'tır (`0F 00`) ve parça 547 byte'tan (`0x223`) 304 byte'a (`0x130`) sıkışır. Açıldığında içinde tek sayfalık bir `<sheets>` listesi vardır: `Sheet1`, `r:id="rId1"` ile bağlanır. İlişki dosyası `xl/_rels/workbook.xml.rels`, `rId1` kimliğini `/xl/worksheets/sheet1.xml` yoluna çevirir.

4.867. ofsetteki [merkezi dizin sonu kaydı](/tr/pattern/zip-end-of-central-directory/) 9 kayıt sayar ve `0x10C5` ofsetindeki dizini gösterir. Okuyucuların neden oradan başladığını [ZIP'in sondan okunması üzerine yazı](/tr/blog/why-zip-is-read-from-the-end/) anlatıyor.

## Sunumun içi

PPTX örneğinde 38 kayıt var, çoğu şablon: bir asıl slayt, on bir slayt düzeni ve bir tema. Sunum parçası 1.742. ofsette başlar:

```
000006ce: 504b 0304 1400 0000 0800 0000 215c 0577  PK..........!\.w
000006de: 9c0f 3b02 0000 b40c 0000 1400 0000 7070  ..;...........pp
000006ee: 742f 7072 6573 656e 7461 7469 6f6e 2e78  t/presentation.x
```

`ppt/presentation.xml` 3.252 byte'tır (`0xCB4`) ve 571 byte'a (`0x23B`) sıkışır. İçinde `<p:sldIdLst>`, kimliği 256 olan tek bir slaydı listeler; `<p:sldSz>` slayt boyutunu 9.144.000 × 6.858.000 EMU olarak belirler. İnç başına 914.400 EMU ile bu 10 × 7,5 inçtir, yani 4:3 ekran boyutu.

## AndroidManifest.xml ve classes.dex bir APK'yı işaretler

APK'da `[Content_Types].xml` yoktur. Bu site bir ZIP'i, `AndroidManifest.xml` ile birlikte `classes.dex`, `resources.arsc` ya da `lib/` altında bir yerel kütüphane taşıyorsa veya bu manifest ikili XML ise APK sayar. Örnek manifesti ilk sırada tutar:

```
00000000: 504b 0304 0000 0000 0800 0000 2100 12a0  PK..........!...
00000010: c52b de01 0000 d404 0000 1300 0000 416e  .+............An
00000020: 6472 6f69 644d 616e 6966 6573 742e 786d  droidManifest.xm
```

İki alan Office dosyalarından farklıdır. Gereken sürüm `00 00`'dır; tarih `21 00`'dır ve en erken DOS tarihi olan 1980-01-01'e karşılık gelir. Manifest metin XML değildir. Açıldığında 1.236 byte'ı `03 00 08 00` ile başlar; bu, Android ikili XML başlığıdır.

Açılmış `classes.dex` dosyası `dex\n037\0` ile başlar: Dalvik çalıştırılabilirinin sihirli değeri ve 037 sürümü.

## 4 byte'a hizalanmış, sıkıştırılmamış bir kayıt

`resources.arsc` sıkıştırılmadan saklanır (yöntem `0`) ve başlığında 9 byte'lık bir ek alan taşır:

```
0000022d: 7265 736f 7572 6365 732e 6172 7363 35d9  resources.arsc5.
0000023d: 0500 0400 0000 0002 000c 0028 0000 0000  ...........(....
```

Ek alanın kimliği `0xD935`'tir; 5 byte veri, 4 değeri ve üç sıfır byte içerir. Görevi [hizalamadır](/tr/glossary/alignment/): 40 byte'lık kaynak tablosu 580. ofsette, yani 4'ün katında başlar. Böylece Android tabloyu kopyalamadan doğrudan dosyadan belleğe eşleyebilir.

## Merkezi dizinden önce APK İmza Bloğu

Son yerel kayıt `META-INF/MANIFEST.MF`, 2.238. ofsette biter. Sonraki 1.858 byte sıfırdır. 4.096. ofsette (`0x1000`) sıradan hiçbir ZIP'te bulunmayan bir şey başlar.

Bu, APK Signature Scheme v2 ve sonrasının tanımladığı APK İmza Bloğu'dur. Kayıt verisiyle merkezi dizin arasında durur; bu yüzden ZIP okuyucuları onu hiç görmez. Yapısı şöyle:

| Ofset | Boyut | Alan | Buradaki değer |
|---|---|---|---|
| 4096 | 8 | Blok boyutu | 4.088 byte |
| 4104 | 8 | Çift uzunluğu | 617 byte |
| 4112 | 4 | Çift kimliği | `0x7109871A`, v2 imzası |
| 4729 | 8 | Çift uzunluğu | 617 byte |
| 4737 | 4 | Çift kimliği | `0xF05368C0`, v3 imzası |
| 5354 | 8 | Çift uzunluğu | 2.806 byte |
| 5362 | 4 | Çift kimliği | `0x42726577`, verity dolgusu |
| 8168 | 8 | Blok boyutu, yeniden | 4.088 byte |
| 8176 | 16 | Sihirli değer | `APK Sig Block 42` |

Blok, merkezi dizinin başladığı yerde biter:

```
00001fe0: 0000 0000 0000 0000 f80f 0000 0000 0000  ................
00001ff0: 4150 4b20 5369 6720 426c 6f63 6b20 3432  APK Sig Block 42
00002000: 504b 0102 0000 0000 0000 0800 0000 2100  PK............!.
```

Doğrulayıcı bloğu sondan bulur. Son kayıttaki merkezi dizin ofsetini, `0x2000`'i okur ve ondan önceki 16 byte'ta sihirli değeri arar. Sihirli değerin hemen önündeki boyut, bloğun başını verir. Dolgu çifti bloğun tamamını 4.096 byte yapar; böylece merkezi dizin 8.192. ofsete, 4.096 byte'lık bir sınıra düşer.

Örnek, eski v1 JAR imzasını da `META-INF/` içinde tutar; `MANIFEST.MF` üç uygulama kaydının her biri için bir SHA-256 özeti listeler. `S.SF` dosyasındaki `X-Android-APK-Signed: 2, 3` satırı, doğrulayıcıya v2 ve v3 imzalarının da bulunması gerektiğini söyler.

## Sık sorulan sorular

### XLSX ya da APK dosyam neden ZIP arşivi gibi açılıyor?

Çünkü öyledir. XLSX, PPTX, DOCX ve APK dosyaları sabit kayıt adlarına sahip ZIP arşivleridir ve hepsi `PK 03 04` ile başlar. Dosyanın uzantısını `.zip` yaparsanız her arşiv aracı parçaları listeleyip çıkarabilir. Bu sitede adını değiştirmeniz gerekmez: İçerik sekmesi parçaları listeler, Aç düğmesi birini gösterir.

### İkisi de PK ile başlıyorsa bir program XLSX'i PPTX'ten nasıl ayırır?

Kayıt adlarını merkezi dizinden okur. Bir Office paketi `[Content_Types].xml` içermek zorundadır; ana parça çalışma kitabında `xl/`, sunumda `ppt/`, belgede `word/` altında durur.

### [Content_Types].xml ilk kayıt olmak zorunda mı?

Hayır. Open Packaging Conventions kayıt sırasını sabitlemez. Buradaki PPTX örneği onu ilk sırada, XLSX örneği ise dokuzuncu ve son sırada tutar.

### APK İmza Bloğu nedir?

Son kaydın verisiyle merkezi dizin arasına eklenen, kimlik-değer çiftlerinden oluşan bir bloktur. Bloğun kendisi dışında tüm dosyayı kapsayan v2 ve v3 imzalarını tutar. Bir boyut alanı ve 16 byte'lık `APK Sig Block 42` sihirli değeriyle biter.

