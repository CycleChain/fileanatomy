---
title: Bir .deb paketinin içi, byte byte
description: Debian paketi, üç dosya tutan bir ar arşividir. 766 byte'lık bir paketi baştan sona yürüyüp her başlığı elle okuyoruz.
date: 2026-12-11
updated: 2026-12-22
tags: deb, debian, ar arşivi, paketleme
formats: deb, tar, gzip
---

Her `apt install` komutu `.deb` dosyaları indirir. Format, çoğu kişinin sandığından eski ve basittir: `.deb` bir Unix `ar` arşividir. Statik kütüphaneleri (`.a` dosyaları) tutan kapsayıcının aynısıdır ve içinde sabit sırada üç üye bulunur.

Aşağıdaki örnekler, [Debian paketi sayfasındaki](/tr/deb/) 766 byte'lık örnek paketten alındı. O sayfada her alana tıklayıp inceleyebilirsiniz.

## Arşiv imzası

Dosya sekiz byte'lık bir metinle başlar:

```
00000000: 213c 6172 6368 3e0a  !<arch>.
```

Bu, `!<arch>` ve ardından gelen bir satır sonudur. Dosyada bundan başka genel bir bilgi yoktur: üye sayısı da dizin de tutulmaz. Okuyucu, dosya bitene kadar üyeleri sırayla yürür.

## Üye başlığı 60 byte metindir

İmzanın hemen ardından ilk üyenin başlığı gelir:

```
00000008: 6465 6269 616e 2d62 696e 6172 7920 2020  debian-binary
00000018: 3137 3637 3232 3536 3030 2020 3020 2020  1767225600  0
00000028: 2020 3020 2020 2020 3130 3036 3434 2020    0     100644
00000038: 3420 2020 2020 2020 2020 600a            4         `.
```

Tüm sayılar ASCII olarak yazılır ve boşlukla doldurulur. Bu yüzden başlık sabit genişlikte sütunlara ayrılır:

| Ofset | Boyut | Alan | Buradaki değer |
|---|---|---|---|
| 0 | 16 | Ad | `debian-binary` |
| 16 | 12 | Değişiklik zamanı | `1767225600`, yani 2026-01-01 00:00 UTC |
| 28 | 6 | Sahip kimliği | `0` (root) |
| 34 | 6 | Grup kimliği | `0` |
| 40 | 8 | Kip, sekizlik tabanda | `100644`, herkesin okuyabildiği normal dosya |
| 48 | 10 | Boyut, onluk tabanda | `4` |
| 58 | 2 | Bitiş işareti | `` ` `` ve satır sonu |

Bitiş işareti tutarlılık kontrolü içindir. Okuyucu bir başlığa geldiğinde 58. byte'ta `60 0A` bulamazsa ofsetleri yanlıştır.

## Sabit sırada üç üye

İlk üye `debian-binary` dört byte tutar: `2.0` ve bir satır sonu. Bu, paket biçiminin sürümüdür; dpkg ana sürümünü tanımadığı paketleri reddeder.

İkinci üye `control.tar.gz`, 72. ofsette başlar. İçinde `control` dosyası olan bir tar arşividir: paket adı, sürüm, mimari, bağımlılıklar ve açıklama. Gerçek paketler buraya `postinst` gibi bakımcı betiklerini ve bir `md5sums` listesini de koyar. Örnekte verisi `1F 8B 08` ile başlar; bu gzip imzası ve DEFLATE yöntemidir.

Üçüncü üye `data.tar.gz`, 442. ofsette başlar ve kurulacak dosyaları kök dizine göre yollarıyla tutar. Örnekte tek dosya vardır: `./usr/share/doc/fileanatomy-sample/README`.

Debian iki tar için de başka sıkıştırıcılara izin verir. Yeni paketler genellikle `data.tar.xz` ya da `data.tar.zst` içerir ve hangisinin kullanıldığını üye adı söyler. Byte haritası sıkıştırmayı üye verisinin sihirli sayısından adlandırır; adı yanlış verilmiş bir üye de doğru görünür.

## Çift ofsetlere dolgu

`ar` her başlığı çift ofsette tutar. Bir üyenin boyutu tek olduğunda ardından bir satır sonu byte'ı gelir ve boyut alanı bu byte'ı saymaz. Örnekteki üç üyenin boyutu çifttir (4, 310 ve 264 byte), bu yüzden dolgu yoktur. Kontrol arşivi 311 byte olan bir pakette sonraki başlıktan önce tek bir `0A` bulunurdu.

## GNU ve BSD adları

Ad alanı 16 karakterdir; Debian'ın üç üyesine bu yeter. Daha uzun ad gereken diğer `ar` dosyaları bu sorunu birbiriyle uyumsuz iki yolla çözmüştür. GNU `ar` adları eğik çizgiyle bitirir ve uzun adları `//` adlı bir tablo üyesinde tutar. BSD `ar` ise `#1/` ve bir uzunluk yazar, adı üye verisinin başına koyar. Bu sitedeki byte haritası ikisini de okur.

## Kendiniz okuyun

Her Unix sisteminde bir paketi `ar` ile listeleyebilirsiniz:

```bash
ar t paket.deb
ar x paket.deb control.tar.gz
tar -xzf control.tar.gz ./control
```

Ya da bir `.deb` dosyasını [Debian paketi sayfasına](/tr/deb/) bırakın: başlıklar, sürüm üyesi ve iki tar ayrı alanlar olarak görünür, hiçbir şey yüklenmez. Dosyaları görmek için İçerik sekmesine geçin ve `control.tar.gz` ya da `data.tar.gz` üyesinin yanındaki Aç düğmesine basın; `.tar.xz` üyeleri de aynı biçimde açılır. Sayfa en çok 64 MB'a kadar tar'ı açar; tar'ın kendi İçerik sekmesi dosyaları, her birinin yanında bir Aç düğmesiyle listeler. `.tar.zst` ile biten üyeler açılmaz. Bir XZ üyesinin içinin nasıl göründüğü [.xz dosyasının içinde](/tr/blog/inside-an-xz-file/) yazısındadır.
