---
title: Sihirli sayılar: dosya kendini nasıl tanıtır
description: Sihirli sayı, dosyayı açan ve formatını adlandıran byte dizisidir. Yaygın olanların hex listesi (PNG, PDF, ZIP, ELF, EXE) ve neyi yakaladıkları.
date: 2026-12-11
updated: 2026-12-28
tags: sihirli sayılar, dosya imzaları, dosya türü tespiti
formats: png, zip, tar, wav, elf
---

Sihirli sayı (magic number), genellikle dosyanın en başında duran ve formatını adlandıran sabit bir byte dizisidir: `89 50 4E 47` PNG, `25 50 44 46` (`%PDF`) PDF, `50 4B 03 04` (`PK`) ise ZIP demektir. `foto.png` dosyasının adını `foto.txt` yapın, görüntü uygulaması onu yine açar. Uygulama dosya adına güvenmez. Dosyanın ilk byte'larını okur ve bilinen imzalardan oluşan kısa bir listeyle karşılaştırır. Her imzanın ofsetiyle birlikte daha uzun liste [dosya imzası tablosunda](/tr/blog/file-signatures-guide/#dosya-imzasi-tablosu).

## Deneyin

Birkaç byte'ı hex olarak yazın ya da bilgisayarınızdan bir dosya seçin. Byte'lar bu sitenin byte haritalarında kullandığı eşleyicilerle kontrol edilir, dosya tarayıcınızdan çıkmaz.

<div class="demo">
  <div class="dr">
    <input type="text" value="89 50 4E 47 0D 0A 1A 0A" aria-label="Hex olarak byte'lar" cw-on-input="magic#typed" cw-on-focusin="magic#typed">
    <input type="file" aria-label="Dosya seçin" cw-on-change="magic#file">
  </div>
  <output>Hangi formata ait olduklarını görmek için byte'ları değiştirin ya da bir dosya seçin.</output>
</div>

Başlamak için birkaç örnek: `25 50 44 46 2D` bir PDF, `7F 45 4C 46` bir ELF programı, `50 4B 03 04` ise bir ZIP arşividir.

## Sık görülen imzalar

| Format | İlk byte'lar (hex) | Metin olarak |
|---|---|---|
| PNG | `89 50 4E 47 0D 0A 1A 0A` | `.PNG....` |
| JPEG | `FF D8 FF` | |
| GIF | `47 49 46 38 39 61` | `GIF89a` |
| PDF | `25 50 44 46 2D` | `%PDF-` |
| ZIP, DOCX, APK, JAR | `50 4B 03 04` | `PK..` |
| gzip | `1F 8B` | |
| ELF | `7F 45 4C 46` | `.ELF` |
| Windows PE (EXE, DLL) | `4D 5A` | `MZ` |
| WebAssembly | `00 61 73 6D` | `.asm` |
| SQLite | `53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00` | `SQLite format 3.` |
| [PSD](/tr/psd/) | `38 42 50 53` | `8BPS` |
| [GGUF](/tr/gguf/) | `47 47 55 46` | `GGUF` |
| Debian paketi | `21 3C 61 72 63 68 3E 0A` | `!<arch>.` |

Bunların çoğu bilerek ASCII olarak okunabilir seçilmiştir. Hex dökümüne bakan biri, tabloya bakmadan dosyanın ne olduğunu anlayabilir. [Dosya imzası tablosu](/tr/blog/file-signatures-guide/#dosya-imzasi-tablosu) tar, ISO, MP4, RAR, 7-Zip ve daha fazlasını ofsetleriyle ekler.

## PNG imzası bozuk aktarımları yakalar

PNG'nin sekiz byte'ı formatın adını vermekten fazlasını yapar. Her biri, dosyaların eskiden aktarım sırasında bozulma yollarından birini denetler:

- `89` byte'ının en yüksek biti 1'dir. Sekizinci biti silen bir kanal onu `09` yapar ve kontrol başarısız olur.
- `0D 0A` bir Windows satır sonudur. Satır sonlarını çeviren bir araç bunu `0A` yapar.
- `1A` Ctrl-Z karakteridir ve eski DOS `type` komutunu durdurur; dosya konsola yazdırıldığında görüntü verisi ekrana dökülmez.
- Sondaki `0A` ters yöndeki çeviriyi, yani `0A`'nın `0D 0A`'ya dönüşmesini yakalar.

Başka bir şey gören PNG çözücü, tek bir chunk okumadan dosyanın değiştirildiğini bilir.

## İlk byte'lar yetmediğinde

Birçok format aynı kapsayıcıyı paylaşır. Bu durumda sihirli sayı içeriği değil kapsayıcıyı adlandırır. Bir Word belgesi, bir Android uygulaması ve bir Java arşivi `PK` ile başlar, çünkü üçü de ZIP dosyasıdır. Onları ayırmak için içeriye bakmak gerekir: DOCX'te `word/document.xml` girdisi, APK'de `AndroidManifest.xml` bulunur. RIFF de aynı şekilde çalışır. `RIFF` WAV, AVI ve WebP dosyalarını açar; asıl tür 8. ofsetteki dört byte'tır: `WAVE`, `AVI ` ya da `WEBP`.

Bazı imzalar 0. ofsette hiç değildir. tar arşivi `ustar` imzasını ilk başlığının içinde, 257. ofsette tutar. ISO 9660 disk görüntüsünde `CD001`, içeriğini standardın tanımlamadığı 32 KB'lık sistem alanından sonra, 32769. ofsettedir.

Sihirli sayı gerçekten bir sayı da olabilir. Bir [PCAP yakalaması](/tr/blog/inside-a-pcap-file/) 0xA1B2C3D4 ile başlar; bu dört byte'ın sırası, okuyucuya dosya başlığındaki ve paket başlıklarındaki öteki sayıların byte sırasını söyler.

Tanınan her değer sihirli sayı değildir. `CDCDCDCD` ve `BAADF00D`, [hata ayıklama araçlarının belleğe yazdığı dolgu desenleridir](/tr/blog/memory-fill-patterns/) ve hiçbir formatı adlandırmaz.

CSV, JSON ve Markdown gibi düz metin formatlarının imzası yoktur. Araçlar bunları içerdikleri karakterlerden tahmin eder; bir `.csv` dosyasının bazen yanlış kodlamayla açılmasının sebebi budur.

## Daha fazlası

Bu sitedeki her format sayfası imza alanıyla başlar ve onu açıklar. [PNG](/tr/png/) ve [ZIP](/tr/zip/) sayfaları iyi bir başlangıçtır. Her haritanın altındaki Kaitai Struct ve ImHex tanımları aynı kontrolleri kod olarak gösterir.
