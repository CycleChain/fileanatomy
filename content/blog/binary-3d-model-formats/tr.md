---
title: Binary 3D modeller sahneyi nasıl saklar: FBX, 3DS ve GR2
description: FBX sahneyi düğüm kayıtları ağacı, 3DS 2 byte kimlikli ve 4 byte uzunluklu bloklar, Granny GR2 ise yeniden konumlamalarla düzeltilen bölümler olarak saklar.
date: 2026-12-11
updated: 2026-12-26
tags: 3d modeller, fbx, 3ds, granny 3d, gr2, mesh, oyun varlıkları
formats: fbx, max3ds, gr2, obj, gltf
---

Bir 3D model dosyası bir ağaç tutar: sahne, nesneler, mesh'ler, en altta da köşe ve yüz listeleri. FBX bu ağacı, nerede bittiğini bilen adlı düğüm kayıtlarıyla yazar. 3DS, ne kadar uzun olduğunu bilen numaralı bloklarla yazar. Granny 3D (`.gr2`) ise ham bellek bölümlerini ve düzeltilecek işaretçilerin tablosunu saklar.

Örnekler: Blender'dan çıkmış 15.180 byte'lık bir FBX küp, 473 byte'lık bir 3DS küp ve 288 byte'lık bir GR2 dosyası.

## FBX: 27 byte'lık başlık, ardından düğüm kayıtları

Binary bir [FBX dosyası](/tr/fbx/) sabit 27 byte'lık bir başlıkla açılır:

```
00000000: 4b61 7964 6172 6120 4642 5820 4269 6e61  Kaydara FBX Bina
00000010: 7279 2020 001a 00e8 1c00 00a2 0700 0000  ry  ............
```

İlk 21 byte `Kaydara FBX Binary`, iki boşluk ve bir sıfır byte'tır. [Sihirli değer](/tr/magic/4b-61-79-64/), formatı Autodesk'ten önce geliştiren Kaydara'nın adını taşır. Ardından `1A` byte'ı, bir byte sırası işareti (`00` little-endian, `01` big-endian) ve 4 byte'lık sürüm gelir: `E8 1C 00 00`, yani 7400, FBX 7.4. Çoğu dosya gibi bu örnek de little-endian'dır.

İlk düğüm kaydı 27. ofsette başlar. 7500 öncesi sürümlerde kayıt başlığı 13 byte artı addır:

| Ofset | Boyut | Alan |
|---|---|---|
| 0 | 4 | Bitiş konumu: düğümün, alt düğümleriyle birlikte bittiği mutlak ofset |
| 4 | 4 | Özellik sayısı |
| 8 | 4 | Özellik listesinin byte cinsinden uzunluğu |
| 12 | 1 | Ad uzunluğu |
| 13 | n | Ad, sıfırla bitmez |

Örnekteki ilk kaydın bitiş konumu `0x7A2` (1954), özelliği yok, adı `FBXHeaderExtension`. 7500 ve sonraki sürümler ilk üç alanı 64 bite genişletir. Bu yüzden ayrıştırıcı önce sürümü okumak zorundadır.

## FBX ağacında yürümek

Her düğüm mutlak bitiş ofsetini sakladığı için tek bir atlama koca bir alt ağacı geçer. Örnekte bitişten bitişe atlayınca en üst seviyede on bir düğüm çıkar: `FBXHeaderExtension` ile başlar, `Takes` ile biter. Mesh, 11290 ile 14790 ofsetleri arasındaki `Objects` düğümündedir.

15000. ofsette okuyucu 13 sıfır byte bulur. Bu boş kayıt en üst listeyi bitirir; her alt düğüm listesi de aynı şekilde biter. 15013. ofsetteki 167 byte'lık alt bilgi dosyayı son byte'ına kadar doldurur.

## FBX özellikleri ve sıkıştırılmış diziler

Her özellik bir byte'lık tür koduyla başlar. Tekil değerler `Y` int16, `C` bool, `I` int32, `F` float, `D` double ve `L` int64'tür. `S` dize, `R` ham byte'tır; ikisi de 4 byte'lık bir uzunluk taşır. Küçük harfli `f d l i b` dizilerdir. Örnek dosya `I S R D L d i C` türlerini kullanır.

Köşe konumları `Objects` ve `Geometry` altındaki `Vertices` düğümündedir:

```
00002caf: fa2c 0000 0100 0000 3600 0000 0856 6572  .,......6....Ver
00002cbf: 7469 6365 7364 1800 0000 0100 0000 2900  ticesd........).
00002ccf: 0000 7801 6360 0081 0ffb c114 61da 1e4d  ..x.c`......a..M
```

13 byte'lık kayıt başlığı ve addan sonra özellik gelir: tür `d` (float64 dizisi), 24 eleman, kodlama 1, sıkıştırılmış uzunluk 41. Kodlama 1, [zlib](/tr/glossary/zlib/) demektir ve veri `78 01` zlib başlığıyla başlar. 41 byte açılınca 192 byte olur: 24 double, yani küpün 8 köşesinin her biri için üç koordinat. Yüzler hemen ardındaki `PolygonVertexIndex` düğümündedir: 24 int32 değerlik bir `i` dizisi.

## 3DS: 2 byte kimlik ve 4 byte uzunluklu bloklar

3D Studio'nun [3DS formatı](/tr/max3ds/) bir [blok](/tr/glossary/chunk/) ağacıdır. Her bloğun 2 byte'lık bir kimliği ve 4 byte'lık bir uzunluğu vardır. Uzunluk, 6 byte'lık başlığı, veriyi ve tüm alt blokları sayar.

```
00000000: 4d4d d901 0000 0200 0a00 0000 0300 0000  MM..............
00000010: 3d3d c901 0000 3e3d 0a00 0000 0300 0000  ==....>=........
```

Ana bloğun kimliği `0x4D4D` olduğundan her 3DS dosyası [`MM`](/tr/magic/4d-4d/) harfleriyle başlar. Uzunluğu `0x1D9`, yani 473: dosyanın tamamı.

| Kimlik | Blok | Uzunluk | İçerik |
|---|---|---|---|
| 4D4D | Ana blok | 473 | her şey |
| 0002 | Sürüm | 10 | 3 |
| 3D3D | 3D editör | 457 | malzemeler, nesneler |
| AFFF | Malzeme | 34 | `Orange`, RGB 255, 79, 0 |
| 0100 | Ana ölçek | 10 | 1,0 |
| 4000 | Nesne | 397 | `FileAnatomy` |
| 4100 | Üçgen mesh | 379 | köşeler, UV'ler, yüzler |

Okuyucu tanımadığı bir kimliği, uzunluğunu bloğun başına ekleyerek atlar.

## 3DS mesh'i: köşeler ve yüzler

Nesne bloğu, sıfırla biten adını alt bloklarından önce yazar:

```
0000004c: 0040 8d01 0000 4669 6c65 416e 6174 6f6d  .@....FileAnatom
0000005c: 7900 0041 7b01 0000 1041 6800 0000 0800  y..A{....Ah.....
0000006c: 0000 80bf 0000 80bf 0000 80bf 0000 80bf  ................
```

100. ofsetteki `0x4110` köşe listesi 104 byte'tır. İçinde 2 byte'lık 8 sayısı ve her biri üç float32 değerden oluşan 8 köşe vardır. `00 00 80 BF`, −1,0 demektir; yani 0. köşe (−1, −1, −1) noktasıdır. `0x4140` bloğu 8 doku koordinatı ekler.

276. ofsetteki `0x4120` yüz listesi 12 sayısıyla başlar. Her yüz, üç adet 2 byte'lık köşe dizini ve 2 byte'lık bir bayrak alanıdır:

```
00000114: 2041 8f00 0000 0c00 0000 0100 0300 0700   A..............
```

0. yüz, 0, 1 ve 3 numaralı köşelerden oluşur ve bayrakları `0x7`'dir. Blok 143 byte'tır; 12 yüzün gerektirdiğinden 39 byte fazla. Bu 39 byte, 12 yüzün hepsine `Orange` malzemesini atayan iç içe bir `0x4130` bloğudur. Dizinler 16 bit olduğu için bir 3DS mesh'i en fazla 65.535 köşe tutabilir.

## Granny 3D: byte sırasını kodlayan imza

Bir [Granny 3D dosyası](/tr/gr2/) 32 byte'lık bir sihirli blokla başlar. İlk 16 byte, dokuz sabit değerden biridir. Bu değer, dosyanın byte sırasını ve işaretçi boyutunu söyler:

```
00000000: 29de 6cc0 baa4 532b 25f5 b7a5 f666 e2ee  ).l...S+%....f..
00000020: 0700 0000 2001 0000 9258 3b2f 4800 0000  .... ....X;/H...
```

Buradaki değer [little-endian](/tr/glossary/endianness/) ve 32 bit işaretçi demektir. 16-19. byte'lar başlıkların boyutunu tutar: bölüm verisi 236. ofsette başlar. Dosya başlığı 32. ofsettedir:

| Ofset | Boyut | Alan | Değer |
|---|---|---|---|
| 32 | 4 | Sürüm | 7 |
| 36 | 4 | Dosya boyutu | 288 |
| 40 | 4 | [CRC-32](/tr/glossary/crc-32/) | `0x2F3B5892` |
| 44 | 4 | Bölümler ofseti | 32. ofsetten `0x48`, yani 104 |
| 48 | 4 | Bölüm sayısı | 3 |

CRC, dosya başlığından sonraki her şeyi, yani 104. ofsetten sona kadarını kapsar ve örnekte tutar.

## GR2 bölümleri ve yeniden konumlama

Her bölüm başlığı 44 byte'tır. İlki 104. ofsettedir:

```
00000068: 0000 0000 ec00 0000 1800 0000 1800 0000  ................
00000078: 0400 0000 1800 0000 1800 0000 1401 0000  ................
```

Alanlar şunu söyler: sıkıştırma 0 (yok), veri `0xEC` ofsetinde, diskte 24 byte, açılmış hâli de 24 byte, hizalama 4, iki Oodle durak ofseti ve `0x114` ofsetinde bir [yeniden konumlama](/tr/glossary/relocation/) kaydı.

Bölüm verisi, işaretçileri yüklemeden sonra düzeltilen bir bellek görüntüsüdür:

```
000000ec: 0000 0000 0000 0000 4669 6c65 2041 6e61  ........File Ana
00000114: 0000 0000 0000 0000 0800 0000            ............
```

Yeniden konumlama kaydı, 0. bölümün 0. ofsetindeki işaretçiyi 0. bölüm + 8'e, yani `File Anatomy` dizesine yönlendirir. Yükleyici buna bölümün bellekteki adresini ekler.

## Karşılaştırma için metin formatları

[OBJ](/tr/obj/) aynı küpü metin satırları olarak yazar: köşe için `v -1 -1 -1`, 1'den başlayan dizinlerle yüz için `f 1 2 4`. Başlığı ve uzunluk alanı yoktur.

3D baskıda en sık kullanılan [STL](/tr/stl/) formatının bir metin, bir de binary biçimi vardır ve ikisinde de köşeler paylaşılmaz: her üçgen kendi üç köşesini ve bir normali taşır. Binary biçim 80 byte'lık bir başlık, 32 bitlik bir sayı ve her üçgen için 50 byte'tan oluşur. [STL yazısı](/tr/blog/inside-an-stl-file/) böyle bir dosyayı byte byte okur.

[glTF](/tr/gltf/) sahneyi JSON'da, köşe verisini binary tamponlarda tutar. Tek dosyalık `.glb` biçimi [`glTF`](/tr/magic/67-6c-54-46/) ile başlar; ardından sürüm ve toplam uzunluk gelir; sürüm 2'de bunları bir JSON bloğu ve isteğe bağlı bir binary blok izler. Daha eski glTF 1.0 kabının 20 byte'lık bir başlığı vardır, blokları yoktur. Bu kalıp hakkında daha fazlası: [bloklar, kutular ve atomlar](/tr/blog/container-formats-chunks-boxes-atoms/).

## Sık sorulan sorular

### Binary FBX ile ASCII FBX nasıl ayırt edilir?

Binary FBX, `Kaydara FBX Binary`, iki boşluk ve bir sıfır byte ile başlar. ASCII FBX ise metindir: genellikle `; FBX 7.4.0 project file` gibi bir yorum satırıyla başlar, ardından `FBXHeaderExtension: {` bloğu açılır. İkisi aynı ağacı tutar. Binary dosyada 23. ofsetteki sürüm, düğüm kaydı alanlarının genişliğini belirler.

### Her 3DS dosyası neden MM ile başlar?

En dıştaki 3DS bloğunun kimliği `0x4D4D`'dir. Little-endian yazıldığında bu iki byte `4D 4D`, yani `MM` harfleridir.

### .gr2 dosyası nedir?

`.gr2`, RAD Game Tools'un Granny 3D formatında bir dosyadır ve oyunlarda mesh, iskelet ve animasyon için kullanılır. Bellek bölümlerini yeniden konumlama tablolarıyla sakladığı için yükleyicinin neredeyse hiç ayrıştırma yapması gerekmez.
