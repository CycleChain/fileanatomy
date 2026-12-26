---
title: Bir PCAP dosyasının içi, bir ağ paketi byte byte
description: D4 C3 B2 A1 ne demek, 24 byte’lık pcap başlığında neler var, bir DNS paketi Ethernet’ten sorusuna kadar nasıl okunur ve pcapng nesiyle farklı?
date: 2026-12-26
tags: PCAP, pcapng, Wireshark, tcpdump, ağ paketleri
formats: pcap
---

PCAP dosyası bir ağ paketleri listesidir. 24 byte’lık bir başlıkla başlar. Ardından her paket için zamanını ve boyutunu tutan 16 byte’lık bir başlık, sonra da ağdaki byte’ların kendisi gelir. Dizin yoktur, sonu gösteren bir işaret de yoktur.

Biçimi tcpdump ve kütüphanesi libpcap ortaya çıkardı; [tanımı](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcap/) bugün bir IETF taslağı. Aşağıdaki byte’lar [PCAP sayfasındaki](/tr/pcap/) örnekten: 1.081 byte, 12 paket. Bir bilgisayar DNS’e `example.com` adını soruyor, sunucuyu ARP ile buluyor ve HTTP üzerinden küçük bir sayfa alıyor. İçindeki bütün adresler belgelerde kullanılmak üzere ayrılmış adreslerdir.

## D4 C3 B2 A1 mi, A1 B2 C3 D4 mü

İkisi de aynı sayıdır: 0xA1B2C3D4. İlk dört byte, geri kalanının nasıl okunacağını söyler:

```
00000000: d4c3 b2a1 0200 0400 0000 0000 0000 0000  ................
00000010: 0000 0400 0100 0000 c061 5669 0000 0000  .........aVi....
```

Little-endian bir makine sayının en düşük byte’ını önce saklar; sihirli sayı böylece `D4 C3 B2 A1` olur. Big-endian bir makine `A1 B2 C3 D4` yazar. Okuyan program bu byte’lara bakar ve başlıklardaki diğer bütün sayıların [byte sırasını](/tr/glossary/endianness/) öğrenir.

İkinci bir sihirli sayı olan 0xA1B23C4D, zamanların mikrosaniye değil nanosaniye olduğunu gösterir. Yani dört farklı başlangıç vardır:

| İlk byte’lar | Byte sırası | Zaman birimi |
| :--- | :--- | :--- |
| D4 C3 B2 A1 | little-endian | mikrosaniye |
| A1 B2 C3 D4 | big-endian | mikrosaniye |
| 4D 3C B2 A1 | little-endian | nanosaniye |
| A1 B2 3C 4D | big-endian | nanosaniye |

## 24 byte’lık dosya başlığı

Dosya başlığı paketlerin nasıl okunacağını söyler, ama kaç paket olduğunu söylemez:

| Ofset | Boyut | Alan | Örnekte |
| ---: | ---: | :--- | :--- |
| 0 | 4 | Sihirli sayı | [D4 C3 B2 A1](/tr/magic/d4-c3-b2-a1/) |
| 4 | 2 | Ana sürüm | 2 |
| 6 | 2 | Alt sürüm | 4 |
| 8 | 4 | Ayrılmış, eskiden saat dilimi | 0 |
| 12 | 4 | Ayrılmış, eskiden zamanların doğruluğu | 0 |
| 16 | 4 | SnapLen | 262.144 |
| 20 | 4 | Bağlantı türü | 1, Ethernet |

SnapLen, bir paketten en çok kaç byte saklandığını söyler. SnapLen değeri küçük olan bir yakalamada başlıklar bulunur, ama verinin tamamı bulunmaz.

Bağlantı türü, her paketin hangi başlıkla başladığını söyler. 1 Ethernet, 105 Wi-Fi’dır. 113 ve 276, Linux’ta bütün arayüzler birden yakalandığında görülür. 101 ise paketin doğrudan IP ile başladığını gösterir.

## Paket başlığı

İlk paket 0x18 konumunda başlar. İlk 16 byte ağa değil, dosyaya aittir:

```
00000010: 0000 0400 0100 0000 c061 5669 0000 0000  .........aVi....
00000020: 4700 0000 4700 0000 0200 0000 0053 0200  G...G........S..
```

- `C0 61 56 69`, 1767268800 sayısıdır; 1970’ten beri geçen saniye: 1 Ocak 2026, 12:00:00 UTC.
- `00 00 00 00` saniyenin kesridir, burada 0 mikrosaniye.
- `47 00 00 00` yakalanan uzunluktur, 71 byte.
- İkinci `47 00 00 00` özgün uzunluktur. Paketi SnapLen kesmiş olsaydı daha büyük olurdu.

Paket, 0x28’den 0x6E’ye kadar sonraki 71 byte’ı kaplar. 2. paketin başlığı hiç dolgu olmadan 0x6F’de gelir. Bir program dosyada böyle ilerler: 16 byte oku, yakalanan uzunluk kadar atla, sonraki 16 byte’ı oku.

## Bir paket, katman katman

Bu paket bir DNS sorgusu. Dört başlık arka arkaya durur ve her biri arkasından ne geldiğini söyler:

```
00000020: 4700 0000 4700 0000 0200 0000 0053 0200  G...G........S..
00000030: 0000 0010 0800 4500 0039 1000 4000 4011  ......E..9..@.@.
00000040: a674 c000 020a c000 0235 cf08 0035 0025  .t.......5...5.%
00000050: c28d 1a2b 0100 0001 0000 0000 0000 0765  ...+...........e
00000060: 7861 6d70 6c65 0363 6f6d 0000 0100 01c0  xample.com......
```

Dosya başlığı ne derse desin, bu protokollerin sayıları paketin içinde big-endian’dır.

**Ethernet, 0x28’de 14 byte.** Hedef `02 00 00 00 00 53` ve kaynak `02 00 00 00 00 10` birer MAC adresidir. İlk byte’taki 02 biti, adresi üreticinin değil yerel bir ayarın verdiğini gösterir. `08 00`, arkadan IPv4 geldiğini söyler.

**IPv4, 0x36’da 20 byte.** `45`, sürüm 4 ve 5 × 4 byte’lık başlık demektir. `00 39` toplam uzunluktur, 57 byte. `40` TTL değeridir, 64 sekme; `11` ise 17’dir ve UDP’yi gösterir. `A6 74` bu başlığın sağlamasıdır. Sonra adresler gelir: `C0 00 02 0A` 192.0.2.10, `C0 00 02 35` ise 192.0.2.53’tür.

**UDP, 0x4A’da 8 byte.** `CF 08` kaynak port 53000, `00 35` hedef port 53’tür; DNS sunucuları bu portu dinler. `00 25` uzunluktur: bu başlıkla birlikte 37 byte.

**DNS, 0x52’de 29 byte.** `1A 2B`, yanıtın yineleyeceği bir numaradır. `01 00` bunun bir sorgu olduğunu, `00 01` tek soru bulunduğunu söyler. Ad parça parça yazılır ve her parçanın önünde uzunluğu durur: 07 `example`, 03 `com`, sonda da 0. `00 01 00 01`, Internet sınıfından bir adres kaydı (A) ister.

Dökümdeki son byte olan `C0`, artık 2. paketin zamanına aittir.

## Tutmayan sağlama çoğu zaman hata değildir

Birçok yakalamada giden paketlerin sağlaması yanlış görünür. Bunun olağan nedeni sağlamanın ağ kartına bırakılmasıdır (checksum offloading): sistem hesabı karta bırakır, yakalama ise paketi karttan önce görür. [PCAP sayfası](/tr/pcap/) IPv4, TCP, UDP ve ICMP sağlamalarını denetler ve böyle yarım bırakılmış değerleri tanır.

## pcap ve pcapng

pcapng daha yeni biçimdir ve Wireshark varsayılan olarak onu kaydeder. pcap’in bir uzantısı değildir; [kendi taslağında tanımlanan](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/) bir blok zinciridir:

```
00000000: 0a0d 0d0a 4000 0000 4d3c 2b1a 0100 0000  ....@...M<+.....
```

`0A 0D 0D 0A` ilk bloğun türüdür. İki yönde de aynı okunur; bu yüzden byte sırasını daha sonraki bir alan söyler: 8. ofsetteki `4D 3C 2B 1A`, little-endian olarak 0x1A2B3C4D’dir. Her bloğun uzunluğu hem başında hem sonunda yazar.

| | pcap | pcapng |
| :--- | :--- | :--- |
| Başlangıcı | D4 C3 B2 A1 ve üç benzeri | 0A 0D 0D 0A |
| Bağlantı türü | dosya için tek | her arayüz için ayrı |
| Zaman | saniye ve kesri | 64 bitlik tek sayı, birimi arayüze göre |
| Yorum, makine adı, sayaç | yok | var |
| Şifre çözme anahtarı | yok | olabilir |

## Sık sorulan sorular

### PCAP dosyasının içinde ne olduğunu nasıl görürüm?

Wireshark ile açın ya da `tcpdump -nn -r dosya.pcap` komutunu çalıştırın. [PCAP sayfası](/tr/pcap/) hangi byte’ın hangi alana ait olduğunu gösterir. Dosyayı tarayıcınızda okur, hiçbir yere yüklemez.

### Yarım kalmış bir PCAP dosyası onarılabilir mi?

Kopmadan önceki paketler tamdır. Yalnızca sonuncusu kaybolur; bir program diğerlerini yeni bir dosyaya kaydedebilir. Ortadaki bir uzunluk alanı bozulmuşsa arkasındaki paketleri bulmak zordur, çünkü bir paketin nerede başladığını gösteren bir işaret yoktur.

### PCAP dosyasında kişisel veri olur mu?

Hemen her zaman. Adresler, zamanlar, DNS sorgularındaki adlar ve şifrelenmemiş her şeyin tam metni içindedir. Bir yakalamayı denetlemeden yayımlamayın.
