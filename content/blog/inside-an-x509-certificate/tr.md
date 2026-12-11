---
title: Bir X.509 sertifikasının içi, byte byte
description: X.509 sertifikası DER ile kodlanmış ASN.1'dir: etiket, uzunluk, değer ağacı. 802 byte'lık PEM dosyasını 552 byte'a çözüp her alanı okuyoruz.
date: 2026-12-11
tags: x509, sertifika, asn.1, der, pem, tls
formats: x509
---

Hemen her HTTPS el sıkışmasında sunucu bir X.509 sertifikası gönderir. Dosya rastgele bir metin yığını gibi görünür, ama altında küçük ve katı bir ağaç vardır: her değer bir etiket byte'ı, bir uzunluk ve değerin kendisi olarak yazılır. Bu üç parçayı okuyabildiğinizde her sertifikayı elle okuyabilirsiniz.

Aşağıdaki örnekler, [X.509 / PEM sayfasındaki](/tr/x509/) 802 byte'lık örnek sertifikadan alındı. O sayfada her alana tıklayabilirsiniz. Sertifika `fileanatomy.com` için kendinden imzalıdır ve eliptik eğri P-256 anahtarı taşır.

## PEM, iki metin satırı arasındaki base64'tür

Örnek dosya düz ASCII ile başlar:

```
00000000: 2d2d 2d2d 2d42 4547 494e 2043 4552 5449  -----BEGIN CERTI
00000010: 4649 4341 5445 2d2d 2d2d 2d0a 4d49 4943  FICATE-----.MIIC
00000020: 4a44 4343 4163 7167 4177 4942 4167 4949  JDCCAcqgAwIBAgII
```

İlk 28 byte, `-----BEGIN CERTIFICATE-----` satırı ve bir satır sonudur. Bir [PEM](/tr/glossary/pem/) dosyasını tanıtan şey bu beş tiredir. [`2D 2D 2D 2D` sözlük kaydı](/tr/magic/2d-2d-2d-2d/), aynı başlangıcı paylaşan `PRIVATE KEY` ve `CERTIFICATE REQUEST` gibi diğer etiketleri listeler.

28. ofsetten itibaren dosya, satır başına 64 karaktere bölünmüş base64'tür. Son base64 satırı 775. ofsette biter; kapanış satırı 776 ile 801 arasındaki ofsetleri doldurur:

```
00000300: 7a57 4852 422b 410a 2d2d 2d2d 2d45 4e44  zWHRB+A.-----END
00000310: 2043 4552 5449 4649 4341 5445 2d2d 2d2d   CERTIFICATE----
00000320: 2d0a                                     -.
```

Hesap tam tutar. Sertifika 552 byte'tır ve base64 her 3 byte'ı 4 karaktere çevirir, yani 736 karakter gerekir. Bu, 64'lük 11 tam satır ve 32'lik bir satır eder; her birinin sonunda bir satır sonu vardır: 748 byte. 28 byte'lık başlık ve 26 byte'lık kapanış eklenince dosyanın boyutu çıkar: 802 byte.

PEM yalnızca bir taşıma zarfıdır. İki satırı atıp base64'ü çözdüğünüzde DER sertifikayı elde edersiniz. Bunlar bir `.der` dosyasının doğrudan tuttuğu byte'ların aynısıdır.

## DER: etiket, uzunluk, değer

[ASN.1 DER](/tr/glossary/asn1-der/) bir [TLV](/tr/glossary/tlv/) kodlamasıdır. Her öğe bir etiket byte'ı, bir uzunluk ve değerden oluşur. Çözülen ilk dört byte şunlardır:

```
30 82 02 24
```

| Byte | Anlamı |
|---|---|
| `30` | Etiket: SEQUENCE, bileşik |
| `82` | Uzun biçimli uzunluk: sonraki 2 byte uzunluktur |
| `02 24` | Uzunluk 548 |

128'den küçük bir uzunluk tek byte'a sığar. Daha büyükse ilk uzunluk byte'ı `80` artı ardından gelen uzunluk byte'larının sayısıdır. Yani sertifikanın tamamı 4 byte başlık ve 548 byte içerikten oluşur: 552 byte.

Neredeyse her PEM sertifikasının `MII` ile başlamasının nedeni budur. `30 82` ve ardından 256 ile 16383 arasında bir uzunluk her zaman `MII` artı bir karakter olarak kodlanır. Burada `30 82 02`, `MIIC` olur.

Sertifika SEQUENCE'ı tam üç öğe tutar:

| Çözülmüş ofset | Öğe | Boyut |
|---|---|---|
| 0x004 | TBSCertificate, imzalanan kısım | 462 byte |
| 0x1D2 | İmza algoritması | 12 byte |
| 0x1DE | İmza değeri, bir BIT STRING | 74 byte |

## Sürüm ve seri numarası

TBSCertificate, 458 byte'lık bir SEQUENCE olan `30 82 01 CA` ile açılır. İlk alanı sürümdür:

```
A0 03 02 01 02
```

`A0` bağlama özgü bir etikettir, `[0]`. İçinde 1 byte uzunluğunda, değeri 2 olan bir INTEGER (`02`) taşır. Sürümler sıfırdan sayılır, yani 2 değeri v3 demektir; uzantılara izin veren tek sürüm de budur. v1 sertifikalarında `[0]` hiç yer almaz.

Seri numarası düz bir INTEGER olarak gelir: `02 08 1F 2E 3D 4C 5B 6A 79 80`. Bu 8 byte'tır: `1F:2E:3D:4C:5B:6A:79:80`. RFC 5280 en çok 20 byte'a izin verir ve düzenleyen bir seri numarasını asla yeniden kullanmamalıdır.

## OID olarak imza algoritması

```
30 0A 06 08 2A 86 48 CE 3D 04 03 02
```

`06` etiketi bir OBJECT IDENTIFIER'dır. 8 byte, ECDSA with SHA-256 anlamına gelen `1.2.840.10045.4.3.2` olarak çözülür. İlk byte iki sayıyı birlikte tutar: `2A` 42'dir, yani 1 × 40 + 2. Sonraki her sayı byte başına 7 bit olarak yazılır ve sonuncusu dışındaki her byte'ın en üst biti 1'dir. Böylece `86 48` 840, `CE 3D` ise 10045 olur.

Aynı algoritma TBSCertificate'tan sonra bir kez daha yer alır. İçerideki kopya imzanın kapsamındadır, bu yüzden bir saldırgan imzayı bozmadan algoritmayı değiştiremez.

## Düzenleyen ve konu adları

Düzenleyen, çözülmüş 0x023 ofsetinde 62 byte'lık bir SEQUENCE olan `30 3E` ile başlar. Bir ad, SET'lerden oluşan bir listedir ve her SET bir öznitelik tutar: bir OID ve bir dize.

| Öznitelik | OID | Dize türü | Değer |
|---|---|---|---|
| C | 2.5.4.6 (`55 04 06`) | PrintableString (`13`) | `TR` |
| O | 2.5.4.10 (`55 04 0A`) | UTF8String (`0C`) | `File Anatomy` |
| CN | 2.5.4.3 (`55 04 03`) | UTF8String (`0C`) | `fileanatomy.com` |

0x083'teki konu, aynı 62 byte'ı tutar. Düzenleyenin konuyla aynı olması, kendinden imzalı sertifikanın işaretidir.

## Geçerlilik

0x063'teki geçerlilik SEQUENCE'ı, her biri 13 byte olan iki UTCTime değeri (etiket `17`) tutar:

| Alan | Ham metin | Anlamı |
|---|---|---|
| Başlangıç | `261210213617Z` | 2026-12-10 21:36:17 UTC |
| Bitiş | `361207213617Z` | 2036-12-07 21:36:17 UTC |

UTCTime iki basamaklı yıl kullanır. 50 ile 99 arası 19xx, 00 ile 49 arası 20xx anlamına gelir. RFC 5280, 2050 ve sonrası tarihler için GeneralizedTime (etiket `18`, dört basamaklı yıl) ister.

## Açık anahtar

0x0C3'teki SubjectPublicKeyInfo 89 byte'lık bir SEQUENCE'tır. Önce anahtar türünü adlandırır, sonra anahtarı taşır:

- `1.2.840.10045.2.1`: ecPublicKey.
- `1.2.840.10045.3.1.7`: prime256v1 eğrisi, diğer adıyla P-256.
- `03 42 00 04 A8 B7 …`: 66 byte'lık bir BIT STRING.

BIT STRING'in ilk içerik byte'ı kullanılmayan bit sayısıdır, burada 0. Ardından sıkıştırılmamış noktayı belirten `04`, sonra 32 byte X ve 32 byte Y gelir.

## Uzantılar

0x11E'deki `A3` etiketi, 177 byte'lık `[3]` uzantı sarmalayıcısını açar. Her uzantı bir OID, isteğe bağlı bir kritiklik bayrağı (`01 01 FF` TRUE demektir) ve içinde yine DER taşıyan bir OCTET STRING'den oluşur. Örnekte altı uzantı var:

| Uzantı | OID | Kritik | Değer |
|---|---|---|---|
| Basic constraints | 2.5.29.19 | evet | CA: FALSE |
| Key usage | 2.5.29.15 | evet | digitalSignature |
| Extended key usage | 2.5.29.37 | hayır | serverAuth, clientAuth |
| Subject alternative name | 2.5.29.17 | hayır | DNS:fileanatomy.com, DNS:www.fileanatomy.com |
| Subject key identifier | 2.5.29.14 | hayır | 5D:BA:1C:17:… (20 byte) |
| Authority key identifier | 2.5.29.35 | hayır | keyid 5D:BA:1C:17:… |

Anahtar kullanımı `03 02 07 80` BIT STRING'idir: 7 kullanılmayan bit ve `80`. Yani yalnızca 0. bit, digitalSignature, ayarlıdır. Authority key identifier, subject key identifier ile aynıdır; bu da sertifikanın kendini imzaladığını bir kez daha gösterir.

## İmza

0x1DE'deki imza BIT STRING'i `03 48 00` ve ardından gelen 71 byte'tır. ECDSA'da bu byte'lar, r ve s adlı iki INTEGER'dan oluşan bir DER SEQUENCE'ıdır:

```
30 45 02 21 00 DA 21 48 … 02 20 31 13 17 3B …
```

r 33 byte'tır, çünkü ilk byte'ı olan `DA`'nın en üst biti 1'dir. DER INTEGER'ları işaretlidir, bu yüzden değerin pozitif kalması için başına bir `00` eklenir. s `31` ile başlar ve dolguya gerek duymaz, bu yüzden 32 byte'tır. İmza, TBSCertificate'ın tam 462 byte'ını kapsar: çözülmüş 4. ofsetten 465. ofsete kadar.

## Kendiniz okumak için

```bash
openssl x509 -in sample.crt -noout -text
openssl asn1parse -in sample.crt
```

Ya da bir `.crt`, `.pem` veya `.der` dosyasını [X.509 sayfasına](/tr/x509/) bırakın. Her alan bir ad ve çözülmüş bir değer alır; hiçbir şey yüklenmez.

## Sık sorulan sorular

### PEM ile DER arasındaki fark nedir?

DER, sertifikanın ikili kodlamasıdır. PEM ise aynı DER byte'larının base64 hâlidir; 64 karakterlik satırlara bölünür ve `-----BEGIN` ile `-----END` satırları arasına konur. Biri diğerine çevrildiğinde hiçbir alan değişmez ve imza etkilenmez.

### Neden her sertifika MII ile başlıyor?

Sertifika, uzunluğu genellikle iki byte gerektiren (`82`) bir DER SEQUENCE'ıdır (`30`). Base64, `30 82` ve onaltılık `40`'tan küçük bir ilk uzunluk byte'ını `MII` artı bir karaktere çevirir. İçeriği 256 ile 16383 byte arasında olan her sertifika bu şekilde başlar.

### TBSCertificate neleri içerir?

TBS, "to be signed", yani "imzalanacak" demektir. Sürümü, seri numarasını, imza algoritmasını, düzenleyeni, geçerliliği, konuyu, açık anahtarı ve uzantıları tutar. Düzenleyenin imzası yalnızca bu DER byte'ları üzerinden hesaplanır.

### Bir sertifikanın kendinden imzalı olduğunu nasıl anlarım?

Düzenleyen ve konu adlarını karşılaştırın: kendinden imzalı bir sertifikada ikisi aynıdır. Authority key identifier da subject key identifier ile eşleşir. Örnekte ikisi de `5D:BA:1C:17:…` değerini taşır.

### ECDSA P-256 imzası neden 64 değil de yaklaşık 71 byte?

32 byte'lık r ve s sayıları bir SEQUENCE içinde DER INTEGER olarak saklanır. Bu, etiket ve uzunluklar için 6 byte ekler; en üst biti 1 olan her sayı için de bir `00` byte'ı gelir. Örnekteki imza 71 byte'tır, çünkü o byte'a yalnızca r ihtiyaç duydu.
