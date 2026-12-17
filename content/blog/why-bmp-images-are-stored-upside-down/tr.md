---
title: BMP görüntüleri neden baş aşağı saklanır
description: BMP dosyası önce en alt satırı saklar. 5 × 3 piksellik bir görüntünün byte'larında satır sırası, ofset formülü, dolgu, BGR ve negatif yükseklik.
date: 2026-12-17
tags: bmp, bitmap, piksel, satır dolgusu, bgr
formats: bmp, ico, tga
---

BMP dosyası satırlarını aşağıdan yukarı saklar: dosyadaki ilk piksel, ekranda sol alttaki pikseldir. Başlıktaki yükseklik pozitif olduğunda düzen budur. Negatif yükseklik, satırların yukarıdan aşağı saklandığını gösterir.

## 5 × 3 piksellik bir görüntünün satırları

[BMP sayfasındaki](/tr/bmp/) örnek 94 byte uzunluğundadır; 5 piksel genişliğinde, 3 piksel yüksekliğinde ve piksel başına 8 bitlik bir görüntü tutar. Piksellerden önceki her şey şudur:

```
00000000: 424d 5e00 0000 0000 0000 4600 0000 2800  BM^.......F...(.
00000010: 0000 0500 0000 0300 0000 0100 0800 0000  ................
00000020: 0000 1800 0000 130b 0000 130b 0000 0400  ................
00000030: 0000 0000 0000 0000 0000 ffff ff00 3040  ..............0@
00000040: e000 f080 2000                           .... .
```

Piksellerin yerini belirleyen alanlar:

| Ofset | Byte'lar | Alan | Değer |
|---|---|---|---|
| 0x0A | `46 00 00 00` | Piksel verisi ofseti (`bfOffBits`) | 70 (0x46) |
| 0x12 | `05 00 00 00` | Genişlik | 5 |
| 0x16 | `03 00 00 00` | Yükseklik | 3; pozitif, yani aşağıdan yukarı |
| 0x1C | `08 00` | Piksel başına bit | 8 |
| 0x1E | `00 00 00 00` | Sıkıştırma | 0 (`BI_RGB`, yok) |

Pikseller 0x46'da başlar. Aşağıdaki her satır, dosyada saklanan bir görüntü satırıdır:

```
00000046: 0001 0203 0000 0000  ........
0000004e: 0102 0300 0100 0000  ........
00000056: 0203 0001 0200 0000  ........
```

Her satır 8 byte'tır: 5 palet indeksi ve 3 dolgu byte'ı. 0x46'daki ilk satır, görüntünün en alt satırıdır. 0x56'daki son satır ise en üst satırdır:

| Ekrandaki satır | Ofset | İndeksler | Dolgu |
|---|---|---|---|
| y = 0 (en üst) | 0x56 | `02 03 00 01 02` | `00 00 00` |
| y = 1 | 0x4E | `01 02 03 00 01` | `00 00 00` |
| y = 2 (en alt) | 0x46 | `00 01 02 03 00` | `00 00 00` |

İndeksler, 0x36'daki dört girdili renk tablosunu gösterir. Her girdi sırasıyla mavi, yeşil, kırmızı ve bir ayrılmış byte'tır. 2 numaralı girdi `30 40 E0 00`, yani kırmızı `#E04030` rengidir. Demek ki sol üstteki piksel kırmızıdır ve byte'ı 0x56'dadır: ilk piksel byte'ından 16 byte sonra.

## Herhangi bir pikselin ofseti

Sıkıştırılmamış, aşağıdan yukarı saklanan ve piksel başına en az 8 bit kullanan bir BMP için iki formül yeter:

```
satır adımı = floor((genişlik × piksel başına bit + 31) / 32) × 4
ofset = bfOffBits + (yükseklik − 1 − y) × satır adımı + x × (piksel başına bit / 8)
```

Örnekteki x = 1, y = 0 pikseli için satır adımı floor((5 × 8 + 31) / 32) × 4 = 8'dir. Ofset 70 + (3 − 1 − 0) × 8 + 1 = 87, yani 0x57 çıkar. Oradaki byte `03`, renk tablosunun 3 numaralı girdisi de mavi `#2080F0` rengidir.

Satır adımı her zaman 4'ün katıdır. 24 bitlik bir görüntüde dolgu, genişliğin 4'e bölümünden kalandır: 5 piksellik bir satır 15 byte ve 1 byte dolgudan oluşur, 8 piksellik bir satırda dolgu gerekmez.

## Bu sıra nereden geliyor

Bu düzendeki bitmap'ler 1980'lerin sonundan kalmadır. O dönemde Microsoft ile IBM OS/2'yi birlikte geliştiriyordu; Windows ile OS/2 de neredeyse aynı bitmap formatını kullanıyordu. Microsoft'tan Raymond Chen bu sırayı OS/2 ile uyumlulukla [açıklıyor](https://devblogs.microsoft.com/oldnewthing/20210525-00/?p=105250). OS/2'nin Presentation Manager'ı ekranın başlangıç noktasını, matematikteki grafiklerde olduğu gibi sol alt köşeye koyuyordu; y yukarı doğru artıyordu. Böyle bir sistemde bellekteki ilk satır y değeri en küçük olan satırdır, o da en alttakidir.

Windows'un kendisi y'yi varsayılan olarak yukarıdan sayar, ama aşağıdan yukarı sırayı korudu. Microsoft'un belgeleri bugün de iki türü tanımlar: aşağıdan yukarı DIB'in başlangıç noktası sol alt köşe, yukarıdan aşağı DIB'in başlangıç noktası sol üst köşedir.

## Negatif yükseklik: yukarıdan aşağı BMP

Yükseklik, `BITMAPINFOHEADER` ve sonraki Windows başlıklarında işaretli 32 bitlik bir alandır. Negatif olduğunda saklanan ilk satır en üst satırdır ve gerçek yükseklik bu sayının mutlak değeridir. Yukarıdaki örnek dosya yukarıdan aşağı saklansaydı 0x16 ofsetinde −3, yani `FD FF FF FF` yazardı.

İki sınır vardır:

- Yukarıdan aşağı bir bitmap sıkıştırılamaz; bu yüzden RLE görüntüler hep aşağıdan yukarıdır.
- 12 byte'lık eski `BITMAPCOREHEADER` boyutları işaretsiz 16 bit olarak tutar, dolayısıyla yukarıdan aşağı bir görüntüyü anlatamaz.

Yüksekliği işaretsiz sayan bir okuyucu 3 yerine 4.294.967.293 satır görür; büyük olasılıkla dosyayı reddeder ya da yükleyemez.

## Üç hata ve görünüşleri

| Ne görürsünüz | Kod neyi yanlış yapmıştır |
|---|---|
| Görüntü baş aşağıdır | Saklanan ilk satırı en üst satır saymıştır |
| Görüntü yana yatar; 24 bitlik görüntülerde çoğu zaman renkler de satırdan satıra değişir | Satır dolgusunu atlamamıştır |
| Mavi gökyüzü turuncuya, yüzler maviye döner | Mavi, yeşil, kırmızı sırasını kırmızı, yeşil, mavi diye okumuştur |

İlk ikisi testlerde gizli kalabilir. Üst yarısı alt yarısının aynadaki görüntüsü olan bir test görüntüsü ters dönmeyi gizler. Piksel başına 8 ya da daha fazla bitte, 4'ün katı olan bir genişlik dolgu gerektirmez ve ikinci hatayı gizler. 5 × 3 piksellik örnek ikisini de gösterir.

## Diğer formatlar

[ICO ve CUR](/tr/ico/) dosyalarındaki bir görüntü ya PNG'dir ya da 14 byte'lık dosya başlığı olmayan aynı tür bir bitmap'tir; bu bitmap de aşağıdan yukarıdır. Bitmap'in yükseklik alanında gerçek yüksekliğin iki katı yazar, çünkü renklerin ardından ikinci bir bitmap gelir: piksel başına 1 bitlik AND maskesi. Maskedeki 1, normalde saydam bir pikseli gösterir. Maske de aşağıdan yukarı saklanır.

[TGA](/tr/tga/) seçimi dosyaya bırakır. 0x11 ofsetindeki görüntü tanımlayıcısının 5. biti, saklanan ilk satır en üstteyse 1, en alttaysa 0'dır. [PNG](/tr/png/) ve [GIF](/tr/gif/) her zaman üstten başlar.

[BMP sayfasındaki](/tr/bmp/) Pikseller sekmesi görüntüyü dosyanın kendi byte'larından çizer. Ofsetini ve byte'larını görmek için bir pikselin üzerine, pikselini görmek için de hex görünümündeki bir byte'ın üzerine gelin.

## Sık sorulan sorular

### Her BMP dosyası baş aşağı mı saklanır?

Hayır. Pozitif yükseklik aşağıdan yukarı demektir ve programların çoğu böyle yazar. Negatif yükseklik ise yukarıdan aşağı demektir. 0x16 ofsetindeki 32 bitlik yükseklik alanının işaretine bakın.

### Bir BMP görüntüsü yeniden kodlanmadan nasıl ters çevrilir?

Dosyanın 40 byte ya da daha uzun bir Windows başlığı varsa ve dosya sıkıştırılmamışsa, 0x16 ofsetindeki yüksekliğin işaretini değiştirin. Piksel byte'ları aynı kalır; yukarıdan aşağı bitmap'leri destekleyen okuyucular görüntüyü dikey olarak ters gösterir. Görüntü aynı kalsın, yalnızca saklanma biçimi değişsin istiyorsanız satırların sırasını da ters çevirin.

### Her BMP satırının sonunda neden fazladan sıfır byte'lar var?

Her satır 4 byte'ın katına tamamlanır; böylece her satır 32 bitlik bir sınırda başlar. Dolgu genellikle sıfırdır ve okuyucular onu yok sayar. Piksel başına 1 byte kullanan 5 × 3 piksellik bir görüntü bu yüzden 15 değil 24 byte tutar.

### BMP renkleri neden BGR sırasındadır?

Bu sıra, BMP'nin bütün sayılarında kullandığı little-endian düzenine uyar. 0x00RRGGBB biçiminde yazılan 32 bitlik bir renk, en düşük anlamlı byte'ı önce gelecek şekilde saklanır. Dosyada bu yüzden mavi, yeşil, kırmızı ve ardından kullanılmayan byte yer alır. 24 bitlik pikseller dördüncü byte olmadan aynı sırayı korur.
