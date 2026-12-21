---
title: Bir AAC dosyasının içi, byte byte
description: Ham .aac dosyası, her biri 7 byte başlıklı ADTS çerçevelerinden oluşan bir akıştır. 766 byte'lık, beş çerçeveli bir dosyayı bit bit çözüyoruz.
date: 2026-12-11
tags: aac, adts, ses, mpeg-4, codec
formats: aac, mp3, mp4
---

Bir `.aac` dosyası, önünde ve arkasında hiçbir şey olmayan bir ADTS çerçeveleri zinciridir. ADTS, Audio Data Transport Stream'in kısaltmasıdır ve ISO/IEC 13818-7 (MPEG-2 AAC) ile ISO/IEC 14496-3 (MPEG-4 Audio) standartlarında tanımlanır. Her çerçeve, akışın tüm ayarlarını yineleyen 7 byte'lık bir başlıkla başlar. Böylece bir çözücü akışa herhangi bir çerçeveden katılabilir.

Aşağıdaki örnekler, [AAC sayfasındaki](/tr/aac/) 766 byte'lık örnek dosyadan alındı. O sayfada başlığın her biti ayrı bir alan olarak görünür. Dosya, 22050 Hz'de mono AAC LC sesinden oluşan beş çerçeve tutar.

## Dosya başlığı yok, yalnızca çerçeveler var

Dosya doğrudan ilk çerçeve başlığıyla başlar:

```
00000000: fff1 5c40 1a3f fc                        ..\@.?.
```

Alışılmış anlamda bir sihirli sayı, genel bir başlık ya da çerçeve sayısı yoktur. İlk 12 bitin tamamı 1'dir; bu, `0xFFF` [eşzamanlama sözcüğüdür](/tr/glossary/sync-word/). Akışta yerini kaybeden bir okuyucu, bu 12 biti arayarak ileri tarar ve ardından geçerli bir başlık gelip gelmediğine bakar.

`FF F` zayıf bir imza olduğu için sitenin AAC eşleyicisi daha fazlasını ister. Katman bitleri `00` olmalı, örnekleme frekansı dizini 12'yi aşmamalı ve çerçeve uzunluğu en az başlığı kapsamalıdır. Ayrıca sonraki çerçeve tam olarak bu çerçevenin bittiği yerde başlamalı ya da dosya orada bitmelidir.

## 7 byte'lık başlık, bit bit

Başlık 56 bittir. İlk 28 bit sabit başlıktır ve bir akışın her çerçevesinde aynı kalır. Son 28 bit değişken başlıktır ve çerçeveden çerçeveye değişir.

İlk çerçevenin 56 biti, yani `FF F1 5C 40 1A 3F FC`, alanlara şöyle ayrılır:

| Bit | Alan | Buradaki bitler | Değer |
|---|---|---|---|
| 12 | syncword | `1111 1111 1111` | `0xFFF` |
| 1 | ID | `0` | MPEG-4 (1 ise MPEG-2) |
| 2 | layer | `00` | her zaman `00` |
| 1 | protection_absent | `1` | CRC yok |
| 2 | profile | `01` | AAC LC (nesne türü eksi 1) |
| 4 | sampling_frequency_index | `0111` | 7, yani 22050 Hz |
| 1 | private_bit | `0` | çözücüler yok sayar |
| 3 | channel_configuration | `001` | 1 kanal (mono) |
| 1 | original_copy | `0` | |
| 1 | home | `0` | |
| 1 | copyright_identification_bit | `0` | |
| 1 | copyright_identification_start | `0` | |
| 13 | aac_frame_length | `0 0000 1101 0001` | 209 byte |
| 11 | adts_buffer_fullness | `111 1111 1111` | `0x7FF`, değişken bit hızı |
| 2 | number_of_raw_data_blocks_in_frame | `00` | 1 blok (değer artı 1) |

Bazı alanlar açıklama ister.

Profil alanı, MPEG-4 ses nesne türünün bir eksiğini tutar. Alabileceği dört değer şunlardır: AAC Main (0), AAC LC (1), AAC SSR (2) ve AAC LTP (3, MPEG-2'de ayrılmış).

Örnekleme frekansı dizini, 13 hızlık sabit bir tabloyu gösterir: 96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000 ve 7350 Hz. Örnekteki 7 numaralı dizin 22050 Hz'e karşılık gelir. 13 ile 15 arasındaki dizinler ADTS'de geçerli değildir, bu yüzden eşleyici bunları reddeder.

Kanal yapılandırması 3 bittir ve bir byte sınırının iki yanına yayılır. Üst biti 2. ofsetteki byte'ın (`5C`) son bitidir; alt iki biti ise 3. ofsetteki byte'ın (`40`) ilk iki bitidir. 1 değeri mono, 2 stereo, 7 ise 8 kanal (7.1) demektir. 0 değeri, kanal düzeninin ses verisinin içinde tanımlandığını belirtir.

Çerçeve uzunluğu, başlık dahil tüm çerçeveyi sayar. 13 bitle en büyük çerçeve 8191 byte olabilir.

`0x7FF` arabellek doluluğu, akışın değişken bit hızlı olduğunu gösterir. Başka bir değer, çözücüye bit rezervuarının ne kadar dolu olduğunu söyler.

## Yedi byte mı, dokuz byte mı

`protection_absent` 0 olduğunda başlığın ardından 16 bitlik bir CRC gelir ve başlık 9 byte tutar. CRC, başlığı ve ses verisinin korunan bitlerini kapsar. Birden çok ham veri bloğu ve CRC taşıyan bir çerçevede ayrıca blok konumlarını veren bir tablo bulunur. Örnekte her çerçevede `protection_absent` 1'dir, bu yüzden her başlık 7 byte'tır.

## Çerçeveler nasıl zincirlenir

Dosyada bir çerçeveden sonrakine işaret eden hiçbir şey yoktur. Tek bağ `aac_frame_length` alanıdır: sonraki başlık, geçerli başlıktan o kadar byte sonra başlar. İkinci çerçeve 209 (`0xD1`) ofsetinde başlar:

```
000000d1: fff1 5c40 193f fc                        ..\@.?.
```

İlk dört byte 0. çerçevedekiyle aynıdır, çünkü sabit başlık değişmez. 4. ofsetteki byte artık `1A` yerine `19`'dur ve çerçeve uzunluğu 201 byte olur.

Örnekteki beş çerçeve şöyle dizilir:

| Çerçeve | Ofset | Uzunluk | Ham veri bloğu |
|---|---|---|---|
| 0 | 0 | 209 | 202 byte |
| 1 | 209 | 201 | 194 byte |
| 2 | 410 | 172 | 165 byte |
| 3 | 582 | 172 | 165 byte |
| 4 | 754 | 12 | 5 byte |

Son çerçeve, dosya boyutu olan 766 ofsetinde biter. Bu çerçeve çok kısadır:

```
000002f2: fff1 5c40 019f fc01 1881 b470            ..\@.......p
```

Uzunluk bitleri 12 byte verir: 7 byte başlık ve 5 byte ses.

Her ham veri bloğu, kanal başına 1024 örneğe çözülür. Beş çerçeve 5120 örnek tutar; bu, 22050 Hz'de yaklaşık 0,232 saniyedir. Bir ADTS dosyasının süresi hiçbir yerde saklanmaz. Oynatıcı bunu bulmak için başlıkları tek tek okumak ya da süreyi dosya boyutundan tahmin etmek zorundadır.

## İsteğe bağlı ID3 etiketi

ADTS'de şarkı adı ya da sanatçı için bir alan yoktur. Bazı kodlayıcılar, MP3 dosyalarında olduğu gibi, ilk çerçevenin önüne bir [ID3](/tr/glossary/id3/) sürüm 2 etiketi koyar. Etiket `ID3` metniyle ([`49 44 33`](/tr/magic/49-44-33/)) başlar ve boyutu, byte başına 7 bit kullanan 28 bitlik bir sayıdır.

AAC örneğinde etiket yoktur. Sitenin [MP3 örneğinde](/tr/mp3/) bir tane vardır ve 10 byte'lık başlığı şöyledir:

```
00000000: 4944 3303 0000 0000 0027                 ID3......'
```

Bu, bayraksız 2.3.0 sürümüdür ve boyutu `0x27`, yani 39 byte'tır. Başlık dahil etiketin tamamı 49 byte tutar. AAC ayrıştırıcısı önce böyle bir etiketi atlar, ardından ondan sonraki ilk eşzamanlama sözcüğünü arar.

## MP4 içindeki AAC'de ADTS başlığı yoktur

Bir `.m4a` ya da `.mp4` dosyası aynı AAC sesini farklı bir biçimde saklar. [MP4](/tr/mp4/) kapsayıcısı bir `ftyp` [kutusuyla](/tr/glossary/box/) başlar (4. ofsette [`66 74 79 70`](/tr/magic/66-74-79-70/)) ve ses çerçevelerini hiçbir ADTS başlığı olmadan bir `mdat` kutusunda tutar.

ADTS'nin her çerçevede yinelediği ayarlar, `mp4a` örnek kaydının içindeki bir `esds` kutusuna bir kez yazılır. Orada bir AudioSpecificConfig olarak durur: 5 bit nesne türü, 4 bit örnekleme frekansı dizini ve 4 bit kanal yapılandırması. AAC LC'de ardından üç bayrak biti gelir, böylece yapılandırma 16 bit tutar. Örneğimizdeki akış için (nesne türü 2, dizin 7, 1 kanal, bayraklar 0) bu, `13 88` byte'larını verir. Çerçeve boyutları `stsz` örnek tablosundan, konumları ise `stco` tablosundan gelir.

İki biçim arasında dönüştürme yalnızca 7 byte'lık başlıkları ekler ya da kaldırır. Sesin kendisi değişmez.

## Sık sorulan sorular

### AAC dosyasının dosya imzası nedir?

Ham bir AAC dosyasının sabit bir imzası yoktur. Dosya 12 bitlik ADTS eşzamanlama sözcüğü `0xFFF` ile başlar, bu yüzden ilk iki byte genellikle `FF F1` (MPEG-4, CRC'siz) ya da `FF F9` (MPEG-2, CRC'siz) olur. Önce bir ID3v2 etiketi geliyorsa dosya bunun yerine `49 44 33` ile başlar.

### ADTS başlığı kaç byte'tır?

ADTS başlığı 7 byte'tır; ardından CRC geliyorsa 9 byte olur. Hangisi olduğunu `protection_absent` biti belirler. 1 ise CRC yoktur ve başlık 7 byte'tır; 0 ise 16 bitlik bir CRC gelir ve başlık 9 byte olur. CRC varsa birden çok ham veri bloğu taşıyan çerçeve, ilkinden sonraki her blok için 2 byte daha saklar.

### .aac ile .m4a arasındaki fark nedir?

İkisi de genellikle AAC sesi tutar. Bir `.aac` dosyası, her çerçevesinde 7 byte'lık başlık olan çıplak bir ADTS akışıdır. Bir `.m4a` dosyası ise sesi `mdat` içinde bir kez saklayan ve onu `esds`, `stsz` gibi kutularla tanımlayan bir MP4 kapsayıcısıdır.

### Bir AAC dosyasının süresi nasıl bulunur?

ADTS süre saklamaz. `aac_frame_length` alanını başlıktan başlığa izleyerek çerçeveleri sayın, sonucu ham veri bloğu başına 1024 örnekle çarpın ve örnekleme hızına bölün. Örnekteki 5 çerçeve 5120 örnek verir; bu, 22050 Hz'de yaklaşık 0,232 saniyedir.

### AAC çerçevesi akış ayarlarını neden yineler?

ADTS, alıcının her an yayına katılabildiği yayın ve akış ortamları için tasarlandı. Profili, örnekleme hızını ve kanal sayısını her başlıkta yinelemek, çözücünün herhangi bir çerçeveden başlamasını sağlar. MP4'ün buna ihtiyacı yoktur, bu yüzden ayarları bir kez saklar.
