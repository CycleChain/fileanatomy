---
title: Quake MDL, MD2 ve RenderWare modellerinin içi, byte byte
description: Quake MDL her köşeyi tek başlığın ardında 4 byte'a sığdırır; MD2 tablolarını bölüm ofsetleriyle bulur, RenderWare 12 byte'lık blok başlıklarını iç içe dizer.
date: 2026-12-11
tags: 3d modeller, oyun varlıkları, quake, mdl, md2, renderware, dff, bloklar
formats: mdl, md2, rws
---

Quake'in `.mdl` dosyasında (1996) hiç ofset yoktur: her tablo bir öncekinin ardından gelir, uzunluklarını başlıktaki sayılar verir. Quake II'nin `.md2` dosyası (1997) her tabloya bir ofset verir. PlayStation 2 dönemi Grand Theft Auto oyunlarının motoru RenderWare ise `.dff` modelini, her biri kendi türünü ve boyutunu taşıyan blokların ağacı olarak yazar.

Örnekler: 308 byte'lık bir [MDL](/tr/mdl/) dört yüzlüsü, 332 byte'lık bir [MD2](/tr/md2/) dört yüzlüsü ve tek üçgenli, 464 byte'lık bir RenderWare [DFF](/tr/rws/) dosyası. Üçü de [little-endian](/tr/glossary/endianness/) yazılır. [3D modeller](/tr/models/) kategorisindeki FBX, 3DS ve Granny dosyaları için [binary 3D modeller sahneyi nasıl saklar](/tr/blog/binary-3d-model-formats/) yazısına bakın.

## Quake MDL: 84 byte'lık başlık, ardından her şey sırayla

MDL, "id polygon" anlamındaki `IDPO` [sihirli sayısı](/tr/magic/49-44-50-4f/) ve sürüm numarası 6 ile başlar:

```
00000000: 4944 504f 0600 0000 0000 003e 0000 003e  IDPO.......>...>
00000030: 0100 0000 0800 0000 0800 0000 0400 0000  ................
```

| Ofset | Boyut | Alan | Örnekteki değer |
|---|---|---|---|
| 8 | 12 | Ölçek | (0,125; 0,125; 0,125) |
| 32 | 4 | Sınır yarıçapı | 31,875 |
| 36 | 12 | Göz konumu | (0, 0, 24) |
| 48 | 4 | Kaplama sayısı | 1 |
| 52 | 8 | Kaplama genişliği, yüksekliği | 8, 8 piksel |
| 60 | 4 | Köşe sayısı | 4 |
| 64 | 4 | Üçgen sayısı | 4 |
| 68 | 4 | Kare sayısı | 1 |

Başlığın 84. ofsete kadar kalan kısmını eşzamanlama türü, bayraklar ve ortalama üçgen boyutu doldurur.

### Kaplama ham palet dizinlerinden oluşur

84. ofsette kaplama türü 0 (tek görüntü) gelir, ardından piksel başına bir byte olmak üzere 8 × 8 = 64 byte. Bu byte'lar, 256 renkli Quake paletindeki renklerin dizinleridir. Oyun paleti modelden değil, `gfx/palette.lmp` dosyasından yükler.

### Doku koordinatları ve üçgenler

152. ofsetten itibaren her köşe için üç tane 4 byte'lık tamsayı gelir: bir dikiş bayrağı, ardından kaplama pikseli cinsinden `s` ve `t`. 200. ofsetten itibaren her üçgen, bir "öne bakar" bayrağı ve üç köşe dizininden oluşur:

```
000000c0: 0700 0000 0700 0000 0100 0000 0000 0000  ................
000000d0: 0200 0000 0100 0000 0100 0000 0000 0000  ................
```

Üçgen 0, `0xC8` ofsetinde başlar: öne bakar 1, köşeleri 0, 2, 1.

### 4 byte'a sıkıştırılmış köşeler

Kare 264. ofsette tür 0 (tek poz) ile başlar. Sınır kutusu da köşeler de aynı 4 byte'lık köşe biçimini kullanır: 0-255 arası byte olarak x, y, z ve bir normal dizini.

```
00000110: ffff ff00 7465 7472 6131 0000 0000 0000  ....tetra1......
00000120: 0000 0000 0000 0000 ff00 0001 00ff 0002  ................
```

Sınır kutusunun en büyük köşesi `FF FF FF 00`, ardından 16 byte'lık ad gelir: `tetra1`. 296. ofsetteki köşe 1, `FF 00 00 01`: x 255, normal 1. Konum = byte × ölçek + orijin (burada 0), yani x = 255 × 0,125 = 31,875; bu, sınır yarıçapıdır. Normal dizini, motordaki 162 sabit yönden birini seçer.

## Quake II MD2: bölüm ofsetleriyle dolu bir başlık

68 byte'lık MD2 başlığı [`IDP2`](/tr/magic/49-44-50-32/) ve sürüm numarası 8 ile başlar, ardından sayıları ve ofsetleri tutar:

```
00000000: 4944 5032 0800 0000 4000 0000 4000 0000  IDP2....@...@...
00000010: 3800 0000 0100 0000 0400 0000 0400 0000  8...............
00000020: 0400 0000 1400 0000 0100 0000 4400 0000  ............D...
00000030: 8400 0000 9400 0000 c400 0000 fc00 0000  ................
00000040: 4c01 0000 6d6f 6465 6c73 2f74 6574 7261  L...models/tetra
```

| Ofset | Alan | Değer |
|---|---|---|
| 8, 12 | Kaplama genişliği, yüksekliği | 64, 64 piksel |
| 16 | Kare boyutu | 56 byte |
| 20–32 | Kaplama, köşe, doku koordinatı, üçgen sayıları | 1, 4, 4, 4 |
| 36 | GL komut sayısı | 20 sözcük |
| 40 | Kare sayısı | 1 |
| 44–60 | Kaplamaların, doku koordinatlarının, üçgenlerin, karelerin, GL komutlarının ofsetleri | `0x44`, `0x84`, `0x94`, `0xC4`, `0xFC` |
| 64 | Bitiş ofseti | `0x14C` (332), dosya boyutu |

Kaplama artık dosyanın içinde değildir: `0x44` ofsetinde 64 byte'lık bir yol, `models/tetra/skin.pcx` durur; ayrı bir [PCX](/tr/pcx/) görüntüsünü gösterir.

`0x84` ofsetindeki doku koordinatları 16 bitlik çiftlerdir: (0, 0), (63, 0), (0, 63), (63, 63); 64 piksele bölününce 63/64 = 0,984 olur. `0x94` ofsetindeki 12 byte'lık her üçgen üç köşe dizini ve üç doku koordinatı dizini tutar; böylece bir köşe iki üçgende farklı `s, t` alabilir. MDL bu durumu dikiş bayrağıyla çözer.

### Kare

`0xC4` ofsetindeki kare 56 byte'tır: ölçek için 12, öteleme için 12, ad için 16 ve köşe başına 4.

```
000000c0: 0300 0200 8180 003c 8180 003c 8180 003c  .......<...<...<
000000d0: 0000 80bf 0000 80bf 0000 80bf 7465 7472  ............tetr
000000e0: 6130 3100 0000 0000 0000 0000 ffff ff03  a01.............
```

`81 80 00 3C` ölçeği 2/255, yaklaşık 0,0078'dir; `00 00 80 BF` ötelemesi −1'dir. MDL'den farklı olarak her karenin kendi ölçeği vardır. `tetra01` karesinin köşe 0'ı, `FF FF FF 03`, her eksende 255 × 2/255 − 1 = 1 olarak çözülür; normali 3'tür.

### GL komutları: GPU'ya hazır üçgenler

Son bölüm, OpenGL çizicisinin olduğu gibi gönderdiği üçgen şeritlerini ve yelpazelerini listeler:

```
000000f0: ff00 000f 00ff 002f 0000 ff80 0600 0000  ......./........
00000100: 0000 0000 0000 0000 0000 0000 0000 803f  ...............?
```

`0xFC` ofsetindeki 6 sayısı pozitiftir, yani ardından 6 köşelik bir şerit gelir; negatif sayı yelpaze demektir. Her köşe 12 byte'tır: kayan nokta `s`, kayan nokta `t`, köşe dizini. Dizinler 0, 1, 2, 3, 0, 1'dir ve 0 sayısı listeyi bitirir: 1 + 6 × 3 + 1 = 20 sözcük, başlığın dediği gibi.

## RenderWare DFF: blok içinde blok

RenderWare binary akışının dosya başlığı yoktur. Her [blok](/tr/glossary/chunk/) 12 byte ile başlar: tür, gövde boyutu ve sürümü damgalayan bir kütüphane kimliği.

```
00000000: 1000 0000 c401 0000 ffff 0318 0100 0000  ................
00000010: 0c00 0000 ffff 0318 0100 0000 0000 0000  ................
```

`0x10` türü bir Clump'tır, yani modelin kendisi. Boyutu `0x1C4` (452), 12 eklenince dosya boyutunu verir. `0x1803FFFF` kütüphane kimliği 3.6.0.3 sürümünü ve `0xFFFF` derlemesini taşır. Ardından üç sayı tutan bir Struct bloğu (tür 1, 12 byte) gelir: 1 atomic, 0 ışık, 0 kamera.

| Ofset | Blok | Gövde boyutu |
|---|---|---|
| 36 | Frame List `0x0E` | 84 |
| 132 | Geometry List `0x1A` | 256 |
| 160 | Geometry `0x0F` | 228 |
| 292 | Material List `0x08` | 84 |
| 324 | Material `0x07` | 52 |
| 400 | Atomic `0x14` | 40 |
| 452 | Extension `0x03` | 0 |

Kapsayıcılar kendi alanları için bir Struct bloğuyla başlar; çoğu, eklenti verisi için boş bir Extension bloğuyla biter. Tanınmayan türler boyutlarına bakılarak atlanır.

172. ofsetteki Geometry Struct `0x10006` biçimini tutar: konumlar (bit 1), dokulu (bit 2) ve bir doku koordinatı kümesi (16-23 numaralı bitler). Ardından 1 üçgen, 3 köşe, 1 morph hedefi gelir.

```
000000e0: 0100 0000 0000 0200 4ca6 aa3e 4ca6 aa3e  ........L..>L..>
000000f0: 0000 0000 0000 403f 0100 0000 0000 0000  ......@?........
```

224. ofsetteki üçgen, alışılmadık bir sırada dört 16 bitlik değerdir: köşe 2, köşe 1, malzeme, köşe 3. `01 00 00 00 00 00 02 00` köşe 0, 1, 2 ve malzeme 0 verir. Ardından sınır küresi gelir: merkez (0,3333; 0,3333; 0), yarıçap 0,75. Konumlar düz 32 bitlik kayan noktalardır, 3 köşe için 36 byte. Atomic, çerçeve 0'ı geometri 0'a `0x5` bayraklarıyla bağlar: çarpışma testi ve çizim.

## Sık sorulan sorular

### Quake modelleri köşeleri neden byte olarak saklar?

1996'da bellek kıttı. Model başına (MDL) ya da kare başına (MD2) ölçeklenen eksen başına bir byte, her köşeyi normaliyle birlikte 4 byte'a indirir. Bedeli, eksen başına 256 adımdır.

### MDL dosyası MD2 dosyasından nasıl ayırt edilir?

Sürümü 6 olan `IDPO` Quake MDL'dir, sürümü 8 olan `IDP2` Quake II MD2'dir. `IDP3` ise Quake III'ün MD3 biçimidir.

### RenderWare DFF dosyasının içinde ne vardır?

Bir Frame List, malzemeleriyle bir Geometry List ve bir çerçeveyi bir geometriye bağlayan Atomic'ler tutan bir Clump bloğu. TXD doku sözlükleri de aynı blokları kullanır.

### RenderWare kütüphane kimliği ne anlama gelir?

Sürümü ve derleme numarasını paketler: `0x1803FFFF`, 3.6.0.3 sürümü ve `0xFFFF` derlemesidir. 3.1'den eski dosyalar daha kısa bir damga saklar.
