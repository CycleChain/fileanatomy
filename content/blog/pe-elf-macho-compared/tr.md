---
title: PE, ELF ve Mach-O karşılaştırması, byte byte
description: Windows, Linux ve macOS çalıştırılabilirleri yan yana: başlıklar, bölümler, segmentler, yükleme komutları, giriş noktaları ve içe aktarımlar, üç örnekten.
date: 2026-12-11
tags: pe, elf, mach-o, çalıştırılabilir dosyalar, yükleyiciler, tersine mühendislik
formats: pe, elf, macho
---

PE, ELF ve Mach-O aynı sorunu çözer: işletim sisteminin yükleyicisine dosyanın hangi byte'larını belleğe hangi izinlerle eşleyeceğini ve çalışmaya nereden başlayacağını söylerler. PE (Windows) bir COFF başlığını DOS saplamasıyla sarar ve programı bir bölüm listesi olarak tanımlar. ELF (Linux ve çoğu Unix sistemi) iki ayrı tablo tutar: yükleyici için program başlıkları, araçlar için bölüm başlıkları. Mach-O (macOS ve iOS) her şeyi kısa bir başlığın hemen ardından gelen yükleme komutları listesine koyar. Yazının geri kalanı bu üç formatı, bu sitedeki örneklerden alınmış ofset ve byte'larla yan yana okuyor.

## PE, ELF ve Mach-O bir bakışta

| | PE | ELF | Mach-O |
|---|---|---|---|
| Kullanıldığı yer | Windows, UEFI ürün yazılımı | Linux, Android, BSD'ler, çoğu Unix sistemi | macOS, iOS ve Apple'ın diğer sistemleri |
| Tipik dosyalar | `.exe`, `.dll`, `.sys` | uzantısız, `.so`, `.o` | uzantısız, `.dylib`, `.bundle` |
| Sihirli değer | `MZ`, ardından `e_lfanew`'de `PE\0\0` | `7F 45 4C 46` (`\x7FELF`) | `CF FA ED FE` (64 bit), `CE FA ED FE` (32 bit) |
| Byte sırası | her zaman little-endian | `e_ident[5]`'te belirtilir: 1 little, 2 big | sihirli değerden anlaşılır |
| Başlık boyutu | 64 byte DOS başlığı, 4 byte imza, 20 byte COFF başlığı, genellikle 224 (PE32) ya da 240 byte (PE32+) isteğe bağlı başlık | 52 byte (32 bit) ya da 64 byte (64 bit) | 28 byte (32 bit) ya da 32 byte (64 bit) |
| Yükleyicinin okuduğu | bölüm tablosu ve veri dizinleri | program başlıkları (segmentler) | yükleme komutları |
| Araçların görünümü | aynı bölüm tablosu | bölüm başlıkları | segment komutlarının içindeki bölümler |
| Adres birimi | `ImageBase`'ten RVA | sanal adres | sanal adres, `__TEXT`'ten `entryoff` |
| Dinamik bağlama | içe aktarım dizini: her DLL ve ondan alınan fonksiyonlar | `PT_INTERP` dinamik bağlayıcıyı, `PT_DYNAMIC` içindeki `DT_NEEDED` kayıtları kütüphaneleri adlandırır | `LC_LOAD_DYLINKER`, her kütüphane için bir `LC_LOAD_DYLIB` |
| İmza | Authenticode, sertifika tablosu | formatta yok | `LC_CODE_SIGNATURE` |

### Tek paragrafta PE ve ELF farkı

PE, Windows'un çalıştırılabilir dosya formatıdır; ELF ise Linux'un ve diğer Unix sistemlerinin çoğunun çalıştırılabilir dosya formatıdır. Bir PE dosyası 64 byte'lık bir MS-DOS başlığıyla (`MZ`) başlar ve bu başlığın 0x3C'deki alanı asıl `PE\0\0` başlığını gösterir. Bir ELF dosyası doğrudan 16 byte'lık tanımlama bloğuyla başlar: `7F 45 4C 46`, yani `0x7F` ve ASCII `ELF` harfleri, ardından kelime boyutu, byte sırası ve sürüm. PE programı bir kez, yükleyicinin tek tek eşlediği bir bölüm tablosu olarak tanımlar. ELF onu iki kez tanımlar: yükleyici için program başlıkları (segmentler), bağlayıcılar ve hata ayıklayıcılar için bölüm başlıkları. Bir PE içe aktarımı bir DLL'i ve içindeki bir fonksiyonu adlandırır. ELF yalnızca gereken kütüphaneleri listeler ve dinamik bağlayıcı her sembolü yüklü tüm nesnelerde arar. İki yükleyici de diğerinin dosyalarını kabul etmez; bu yüzden Linux bir Windows programını ancak Wine gibi bir uyumluluk katmanıyla çalıştırır.

## Üç örnek

Üçü de bu site için üretildi ve baştan sona okunabilecek kadar küçük.

| | [hello.exe](/tr/pe/) | [exit42.elf](/tr/elf/) | [hello.macho](/tr/macho/) |
|---|---|---|---|
| Boyut | 2.064 byte | 344 byte | 16.872 byte |
| İşlemci | x86-64 | x86-64 | ARM64 |
| Ne yapar | `ExitProcess(42)` çağırır | 42 ile `exit` çağırır (sistem çağrısı 60) | 20 byte kod, bir "Hello from File Anatomy" dizesi |
| Bağlama | KERNEL32.dll'den içe aktarır | statik, içe aktarım yok | /usr/lib/libSystem.B.dylib'e bağlanır |
| İmza | yok | yok | ad-hoc kod imzası |

Boyut farkları bile bir şey anlatıyor. ELF dosyasında hiç dolgu yok. PE dosyası bölümlerini dosya içinde 512 byte'a hizalıyor. Mach-O dosyası ise `__TEXT` segmentini tam bir 16 KiB'lık sayfaya dolduruyor.

## Her dosya kendini nasıl tanıtır

Her yükleyici işe bir sihirli sayı okuyarak başlar. Formatlar, asıl başlığın nerede olduğunu bilmeden önce ne kadar okumak gerektiği konusunda ayrılır.

```
PE     00000000: 4d5a 9000 0300 0000 0400 0000 ffff 0000  MZ..............
       00000030: 0000 0000 0000 0000 0000 0000 b000 0000  ................
       000000b0: 5045 0000 6486 0300 00f1 5365 0000 0000  PE..d.....Se....
ELF    00000000: 7f45 4c46 0201 0100 0000 0000 0000 0000  .ELF............
Mach-O 00000000: cffa edfe 0c00 0001 0000 0000 0200 0000  ................
```

**PE** 64 byte'lık bir DOS başlığıyla başlar. İlk iki byte'ı `MZ`'dir; son alanı olan 0x3C'deki `e_lfanew` ise bir işaretçidir: `B0 00 00 00`. Yani `50 45 00 00` PE imzası 0xB0'dadır. İkisinin arasında bir DOS programı (0x40'ta; DOS altında çalıştırılınca "This program needs Windows." yazar) ve aşağıda ele alınan Rich başlığı bulunur. Tek başına `MZ`'nin bir PE dosyasını tanımlamak için neden fazla kısa olduğunu [dosya imzaları rehberi](/tr/blog/file-signatures-guide/) anlatıyor.

**ELF** çözümleme için önemli olan her şeyi ilk 16 byte'ına, `e_ident`'e koyar: `7F 45 4C 46` sihirli değeri, ardından 64 bit için `02`, little-endian için `01`, ELF sürüm 1 için `01` ve System V ABI için `00`. Okuyucu tek bir çok byte'lı alan okumadan önce kelime boyutunu ve [byte sırasını](/tr/glossary/endianness/) bilir.

**Mach-O** kelime boyutunu ve byte sırasını sihirli sayının kendisinde taşır. `CF FA ED FE`, little-endian yazılmış `0xFEEDFACF`'tir, yani 64 bitlik sihirli değer. Sonraki dört byte işlemci türüdür: `0x0100000C`, yani ARM64 (`0x01000000` biti 64 bitlik bir işlemciyi işaretler).

## Başlıklar yan yana

Sihirli değerden sonra her formatın aynı temel bilgileri taşıyan sabit bir başlığı vardır.

| Bilgi | PE (COFF + isteğe bağlı başlık) | ELF başlığı | Mach-O başlığı |
|---|---|---|---|
| İşlemci | 0xB4'te `Machine` = `0x8664` (x64) | 0x12'de `e_machine` = 62 (x86-64) | 0x04'te `cputype` = ARM64 |
| Dosya türü | `Characteristics` = `0x22`, EXECUTABLE_IMAGE, LARGE_ADDRESS_AWARE | `e_type` = 2, EXEC | `filetype` = 2, EXECUTE |
| Giriş noktası | `AddressOfEntryPoint` = `0x1000` (bir RVA) | `e_entry` = `0x400078` (sanal adres) | `LC_MAIN` yükleme komutu, `entryoff` = `0x378` |
| Parça sayısı | `NumberOfSections` = 3 | `e_phnum` = 1, `e_shnum` = 3 | `ncmds` = 16, `sizeofcmds` = 824 |
| Başlık boyutu | `SizeOfOptionalHeader` = 240 | `e_ehsize` = 64 | 32 byte, sabit |

PE'nin isteğe bağlı başlığı yalnızca adında isteğe bağlıdır: her görüntüde bulunur. hello.exe'de bu, 240 byte'lık PE32+ türüdür (0xC8'de `0B 02` sihirli değeri) ve yükleyicinin en çok ihtiyaç duyduğu alanları taşır: `ImageBase` = `0x140000000`, `SectionAlignment` = `0x1000`, `FileAlignment` = `0x200`, alt sistem (3, konsol programı) ve 16 veri dizini.

## Bölümler, segmentler ve yükleme komutları

Formatların en çok ayrıldığı yer burası.

### PE: tek bir bölüm tablosu

PE bölüm tablosu isteğe bağlı başlığın ardından gelir. Her kayıt 40 byte'tır; bir ad, sanal boyut ve adres, dosyadaki boyut ve ofset ile izin bayraklarını verir. hello.exe'de üç bölüm var:

| Bölüm | VirtualAddress | Dosya ofseti | Dosyadaki boyut | Bayraklar |
|---|---|---|---|---|
| `.text` | `0x1000` | `0x400` | 512 byte | CODE, EXECUTE, READ |
| `.rdata` | `0x2000` | `0x600` | 512 byte | INITIALIZED_DATA, READ |
| `.bss` | `0x3000` | yok | 0 byte | UNINITIALIZED_DATA, READ, WRITE |

Burada iki hizalama birlikte çalışır. Dosyada her bölüm `FileAlignment`'ın (512 byte) bir katında başlar; bu yüzden `.text`'teki 16 byte'lık kod tam bir 512 byte'lık bloğu kaplar. Bellekte ise her bölüm `SectionAlignment`'ın (4.096 byte) bir katında başlar. Görüntü içindeki adresler göreli sanal adreslerdir (RVA), yani `ImageBase`'ten itibaren ofsetler. Yükleyici her bölümü ayrı ayrı eşler ve kullandığı tek tanım bölüm tablosudur.

### ELF: aynı byte'ların iki görünümü

ELF dosyayı iki kez tanımlar. Program başlıkları neyin eşleneceğini söyler ve yükleyici yalnızca bunları okur. Bölüm başlıkları ise bağlayıcılar ve hata ayıklayıcılar için parçalara ad verir; yükleyicinin onlara ihtiyacı yoktur.

exit42.elf'in 0x40'ta tek bir program başlığı var:

```
00000040: 0100 0000 0500 0000 0000 0000 0000 0000  ................
00000050: 0000 4000 0000 0000 0000 4000 0000 0000  ..@.......@.....
00000060: 8400 0000 0000 0000 8400 0000 0000 0000  ................
00000070: 0010 0000 0000 0000                      ........
```

Tür 1 (`PT_LOAD`), bayraklar 5 (okuma ve çalıştırma), dosya ofseti 0, sanal adres `0x400000`, dosyada ve bellekte 132 byte, hizalama `0x1000`. Bu tek segment ELF başlığını, program başlığını ve kodu tek parça hâlinde eşler. 0x98'deki üç bölüm başlığı ise parçalara ad verir: boş bir bölüm, `.text` (0x78'de 12 byte) ve bölüm adlarını tutan dize tablosu `.shstrtab`. Bölüm başlıklarını silerseniz program yine çalışır. Program başlığını silerseniz çalışmaz.

### Mach-O: yükleme komutları listesi

Mach-O'da ayrı tablolar yoktur. 32 byte'lık başlıktan sonra, her biri bir komut türü ve kendi boyutuyla başlayan yükleme komutları sıralanır; böylece okuyucu tanımadığı komutları atlayabilir. hello.macho'da toplam 824 byte tutan 16 komut var:

| # | Ofset | Komut | Ne söyler |
|---|---|---|---|
| 0 | `0x20` | `LC_SEGMENT_64 __PAGEZERO` | 0 adresinde eşlenmemiş, erişilemez 4 GiB bellek |
| 1 | `0x68` | `LC_SEGMENT_64 __TEXT` | dosyanın 0–16.384 byte'ları, okuma ve çalıştırma, üç bölümle |
| 2 | `0x1A0` | `LC_SEGMENT_64 __LINKEDIT` | `0x4000` dosya ofsetinde 488 byte bağlayıcı verisi |
| 3, 4 | `0x1E8` | `LC_DYLD_CHAINED_FIXUPS`, `LC_DYLD_EXPORTS_TRIE` | dinamik bağlayıcının düzeltmeleri ve dışa aktarımları bulduğu yer |
| 5, 6 | `0x208` | `LC_SYMTAB`, `LC_DYSYMTAB` | 3 sembol ve nasıl gruplandıkları |
| 7 | `0x270` | `LC_LOAD_DYLINKER` | `/usr/lib/dyld` |
| 8 | `0x290` | `LC_UUID` | 128 bitlik bir derleme kimliği |
| 9 | `0x2A8` | `LC_BUILD_VERSION` | macOS, en az 16.0, SDK 26.5, ld 1230.1.0 |
| 11 | `0x2D8` | `LC_MAIN` | giriş noktası ofseti `0x378` |
| 12 | `0x2F0` | `LC_LOAD_DYLIB` | `/usr/lib/libSystem.B.dylib` |
| 15 | `0x348` | `LC_CODE_SIGNATURE` | `0x40D0`'da 280 byte |

Bölümler segment komutlarının içinde yaşar: 0x68'deki `__TEXT` komutunun ardından 80'er byte'lık üç bölüm başlığı gelir: `__text` (0x378'de 20 byte), `__cstring` (0x38C'de 24 byte) ve `__unwind_info` (0x3A4'te 88 byte). `__PAGEZERO` segmenti dosyadan hiçbir şey eşlemez. Bir null işaretçinin ve işaretçi olarak kullanılan herhangi bir 32 bitlik değerin hataya düşmesi için vardır.

## İlk komutu bulmak

Üç örnek de kısa bir komut dizisiyle başlıyor. Giriş noktasından bu koda gitmek, her formatın bir adresi dosya ofsetine nasıl çevirdiğini gösterir.

**PE.** `AddressOfEntryPoint` RVA `0x1000`'dir. `.text` bölümü RVA `0x1000`'de ve dosya ofseti `0x400`'de başlar; yani kod 0x400'dedir:

```
00000400: 4883 ec28 b92a 0000 00ff 15f1 0f00 00cc  H..(.*..........
```

`48 83 EC 28` yığında yer ayırır, `B9 2A 00 00 00` ECX'e 42 koyar (Windows x64 çağrı kuralında ilk argüman), `FF 15 F1 0F 00 00` ise RIP + `0xFF1`'deki bir işaretçi üzerinden çağrı yapar. Sonraki komut RVA `0x100F`'tadır, dolayısıyla işaretçi RVA `0x2000`'dedir: yükleyicinin `ExitProcess`'in adresiyle doldurduğu içe aktarım adres tablosunun ilk kaydı.

**ELF.** `e_entry` `0x400078`'dir. Tek segment dosya ofseti 0'ı `0x400000` adresine eşler, yani kod 0x78 dosya ofsetindedir:

```
00000078: b83c 0000 00bf 2a00 0000 0f05            .<....*.....
```

`B8 3C 00 00 00` EAX'e Linux x86-64'te `exit` sistem çağrısının numarası olan 60'ı koyar. `BF 2A 00 00 00` ilk argüman olarak EDI'ye 42 koyar. `0F 05` `syscall` komutudur. On iki byte, kütüphane yok.

**Mach-O.** `LC_MAIN`, `entryoff` = `0x378` verir; bu, dosya ofseti 0'da başlayan `__TEXT` segmentinin başından itibaren bir ofsettir. 0x378'deki 20 byte'lık ARM64 kodu `ret` komutu olan `C0 03 5F D6` ile biter: `main` kendisini çağırana döner ve dönüş değeri sürecin çıkış durumu olur.

## İçe aktarımlar ve dinamik bağlama

**PE** içe aktarımları, 1 numaralı veri dizininin gösterdiği içe aktarım dizininde listeler (RVA `0x2010`, 40 byte). hello.exe'de `KERNEL32.dll` için tek bir tanımlayıcı ve tek bir fonksiyon var: ipucu 359 ile `ExitProcess`. Aynı kaydı iki paralel tablo tutar: 0x638 dosya ofsetindeki arama tablosu ada başvuruyu saklar, 0x600'deki adres tablosunun üzerine ise yükleyici gerçek adresi yazar.

**ELF** dinamik programları, dinamik bağlayıcıyı adlandıran bir `PT_INTERP` program başlığı ve gereken kütüphaneleri listeleyen bir `PT_DYNAMIC` segmenti taşır. exit42.elf'te ikisi de yok. Doğrudan çekirdekle konuşan statik bir program; bu kadar küçük olmasının sebebi bu.

**Mach-O** dinamik bağlayıcıyı `LC_LOAD_DYLINKER`'da, her kütüphaneyi de bir `LC_LOAD_DYLIB` komutunda adlandırır. Yeni bağlayıcılar düzeltilecek işaretçileri eski ayrı tablolar yerine verinin kendi içinde zincirler olarak tanımlar (`LC_DYLD_CHAINED_FIXUPS`).

## Derleme meta verisi ve imzalar

Çalıştırılabilir dosyalar nasıl derlendiklerini, çoğu zaman yazarlarının beklediğinden daha ayrıntılı kaydeder. Bunun gizlilik açısından ne anlama geldiğini [dosya meta verisi yazısı](/tr/blog/file-metadata-and-privacy/) anlatıyor.

**PE.** COFF başlığında 32 bitlik bir `TimeDateStamp` vardır. hello.exe'de bu `0x6553F100`, yani 2023-11-14 22:13:20 UTC'dir; 1970'ten tam 1.700.000.000 saniye sonrası. Bu kadar yuvarlak bir değer büyük olasılıkla bir saatten alınmadı, bilerek ayarlandı. DOS saplaması ile PE başlığı arasında Rich başlığı durur: Microsoft bağlayıcısının yazdığı ve bir XOR anahtarıyla (burada `0x537FDB94`) maskelediği bir blok. Çözüldüğünde nesne dosyalarını üreten araçları listeler: burada Visual Studio 2019 16.11'in C derleyicisi ve bağlayıcısı, derleme 30159. İsteğe bağlı başlıktaki `CheckSum` alanı (`0x9292`) dosyayla eşleşir. Bir Authenticode imzasına dosya ofsetiyle başvurulacak sertifika tablosu dizini ise boştur.

**ELF.** Bağlayıcılar derlemeyi tanımlayan bir özet içeren `.note.gnu.build-id` bölümü ekleyebilir. exit42.elf'te ne not ne de sembol tablosu var; bu site onu bu yüzden "stripped" olarak raporlar.

**Mach-O.** `LC_UUID`, hata ayıklayıcıların binary'yi hata ayıklama sembolleriyle eşlemek için kullandığı `DAF495B8-EAF2-3787-8B82-7A9328CAA2D0` değerini tutar. `LC_BUILD_VERSION` platformu, en düşük macOS sürümünü, SDK'yı ve bağlayıcı sürümünü kaydeder. `LC_CODE_SIGNATURE` gömülü bir imzayı gösterir: 0x40D0'da bir SuperBlob (`FA DE 0C C0`); içinde ilk 16.592 byte'ı kapsayan beş SHA-256 sayfa özetiyle tek bir CodeDirectory. İmzayı bağlayıcı ekledi ("linker-signed", ad-hoc, sertifikasız), çünkü ARM64'teki macOS en azından böyle bir imzası olmayan kodu çalıştırmaz.

## Dolgu ve son byte'tan sonrası

Her format nerede bittiğini farklı tanımlar; sona eklenen her şey için bu önemlidir.

- **PE** son bölümün ham verisinden sonra biter. hello.exe'de `.rdata` 0x800'de bitiyor ama dosya 2.064 byte: 0x800'den itibaren 16 byte daha var, `FILEANATOMY-OVL` ve bir NUL. Hiçbir başlık onları göstermiyor. Bu bir overlay'dir; kurulum programlarının ve kendiliğinden açılan arşivlerin yüklerini sakladığı yer. Overlay'leri [adli analiz yazısı](/tr/blog/file-forensics-overlays-polyglots-carving/) ayrıntılı inceliyor, terimi ise [overlay sözlük kaydı](/tr/glossary/overlay/) tanımlıyor.
- **ELF** en uzaktaki yapıdan sonra biter: exit42.elf'te son bölüm başlığı tam 344. byte'ta biter.
- **Mach-O** `__LINKEDIT` ile biter ve kod imzası onun sonunda durur. İmzadan sonra eklenen veri imzayı geçersiz kılar, çünkü CodeDirectory dosyayı `codeLimit` değerine kadar özetler.

## Sık sorulan sorular

### Bölüm ile segment arasındaki fark nedir?

ELF'te segment (program başlığı), yükleyicinin tek bir izin kümesiyle eşlediği bir aralıktır; bölüm ise bağlayıcılar ve hata ayıklayıcılar için adlandırılmış bir parçadır. Bir segment genellikle birkaç bölüm içerir. Mach-O iki sözcüğü aynı anlamda kullanır ve bölüm başlıklarını segment komutlarının içine yerleştirir. PE'de yalnızca bölümler vardır ve yükleyici her birini eşler.

### PE dosyası neden MZ ile başlar?

MS-DOS ile uyumluluk için. İlk 64 byte geçerli bir DOS çalıştırılabilir başlığıdır ve ardından, dosya DOS altında çalıştırıldığında bir mesaj yazan küçük bir DOS programı gelir. Windows yükleyicisi asıl PE başlığını bulmak için 0x3C ofsetindeki `e_lfanew`'i okur.

### Bir dosya hem PE hem ELF olabilir mi?

Onları çalıştıran yükleyiciler için hayır: her biri 0. ofsette kendi sihirli değerini bekler, `MZ` ya da `7F 45 4C 46`. Birden çok işlemcide çalışması gereken formatlar başka yöntemler kullanır; örneğin `CA FE BA BE` ile başlayan ve her mimari için bir Mach-O görüntüsü taşıyan Mach-O evrensel binary'leri.

### Mach-O örneği neden diğer ikisinden bu kadar büyük?

`__TEXT` segmenti, macOS'un ARM64'te kullandığı sayfa boyutu olan 16 KiB'a doldurulmuş ve sayfa özetleriyle kod imzası bunun ardında duruyor. ELF örneğinde hiç dolgu yok, PE örneği ise bölümleri 512 byte'a dolduruyor.

### Giriş noktası her formatta nerede saklanır?

PE: isteğe bağlı başlıktaki `AddressOfEntryPoint`, RVA olarak. ELF: ELF başlığındaki `e_entry`, sanal adres olarak. Mach-O: `LC_MAIN` yükleme komutu, `__TEXT` segmentinin başından itibaren ofset olarak (eski dosyalar tam bir yazmaç durumu taşıyan `LC_UNIXTHREAD` kullanır).
