---
title: GGUF ve safetensors: yerel yapay zekâ model dosyasının içi
description: Yerel bir yapay zekâ modelinin dosyasında ne var? GGUF başlığı, meta veri, Q4_K_M blokları, safetensors’ın JSON başlığı ve pickle’ın neden riskli olduğu.
date: 2026-12-26
tags: GGUF, safetensors, kuantizasyon, llama.cpp, yapay zekâ modelleri
formats: gguf, safetensors
---

Yerel bir yapay zekâ modeli, önünde kısa bir açıklama bulunan büyük bir sayı dosyasıdır. Sayılar modelin ağırlıklarıdır. Açıklama, ağırlıkların adını, nasıl saklandığını ve nerede başladığını söyler. İki format yaygındır: llama.cpp, LM Studio ve Ollama’nın çalıştırdığı [GGUF](/tr/gguf/) ve birçok modelin yayımlandığı [safetensors](/tr/safetensors/).

İkisi de program değildir. Bu yazı, bu site için üretilmiş iki küçük örneğin byte’larını izliyor. Düzenleri gerçek bir modelinki gibidir, ama ağırlıkları uydurmadır; yani sohbet edemezler.

## GGUF dosyasının ilk 24 byte’ı

GGUF dosyası dört harf, bir sürüm ve iki sayıyla başlar. 3.936 byte’lık [örneğin](/tr/gguf/) başı şöyle:

```
00000000: 4747 5546 0300 0000 0300 0000 0000 0000  GGUF............
00000010: 1200 0000 0000 0000 1400 0000 0000 0000  ................
00000020: 6765 6e65 7261 6c2e 6172 6368 6974 6563  general.architec
00000030: 7475 7265 0800 0000 0500 0000 0000 0000  ture............
```

| Ofset | Boyut | Alan | Örnekte |
| --- | --- | --- | --- |
| 0 | 4 | Sihirli değer, GGUF harfleri | [`47 47 55 46`](/tr/magic/47-47-55-46/) |
| 4 | 4 | Sürüm | 3 |
| 8 | 8 | Tensör sayısı | 3 |
| 16 | 8 | Meta veri çifti sayısı | 18 |
| 24 | | İlk meta veri çifti | |

Sayılar [little-endian](/tr/glossary/endianness/) saklanır. 3. sürüm big-endian dosyalara da izin verir. Bunu söyleyen bir alan yoktur; okuyucu, sürüm ters okununca anlamsız çıktığı için fark eder. 1. sürümde sayılar 4 byte’tı; llama.cpp o sürümü artık okumaz.

## Meta veri: anahtar, tür, değer

İlk çift 24. ofsette başlar. `14 00 …` anahtarın uzunluğudur: 20 byte. Anahtar `general.architecture`. Sonraki dört byte değerin türüdür. 8 numaralı tür string’dir; bu yüzden yine bir uzunluk gelir, 5, ardından da `llama` metni.

Toplam 13 tür vardır: 8 bitten 64 bite kadar tamsayılar, iki tür kayan nokta, BOOL, STRING ve ARRAY. Ağırlık olmayan her şey bu çiftlerdedir:

- `llama.context_length` ve `llama.block_count`: bağlamın boyutu ve katman sayısı.
- `general.file_type`: tensörlerin çoğunun nasıl saklandığı. 15, Q4_K_M demektir.
- `tokenizer.ggml.tokens`: sözcük dağarcığı, bir string dizisi. Örnekte 8 token var; gerçek modellerde sayı çoğu zaman 100.000’i geçer.
- `tokenizer.chat_template`: bir sohbeti tek bir isteme (prompt) dönüştüren küçük şablon.

## Tensör kayıtları ve veriden önceki boşluk

Son çiftin ardından her tensör için bir kayıt gelir. İlki 0x3FA konumunda başlar:

```
000003f0: 2065 6e64 666f 7220 257d 1100 0000 0000   endfor %}......
00000400: 0000 746f 6b65 6e5f 656d 6264 2e77 6569  ..token_embd.wei
00000410: 6768 7402 0000 0000 0100 0000 0000 0008  ght.............
00000420: 0000 0000 0000 000c 0000 0000 0000 0000  ................
```

Adı `token_embd.weight`, 17 byte. İki boyutu var: 256 ve 8. Türü 0x0C = 12, yani Q4_K; ofseti 0. Ofset dosyanın değil, tensör verisinin başından sayılır.

Kayıtlar 0x4A4 konumunda biter. Veri `general.alignment` değerinin, bu anahtar yoksa 32’nin katında başlamalıdır. Bu yüzden 28 sıfır byte’lık bir [dolgu](/tr/glossary/padding/) gelir ve ilk ağırlık 0x4C0 konumunda durur. Bu [hizalama](/tr/glossary/alignment/) sayesinde program dosyayı belleğe eşler ve sayıları oldukları yerde kullanır.

## Q4_K_M ve Q8_0 ne demek

Kuantizasyon (nicemleme), her ağırlığı daha az bitle saklamaktır. GGUF bunu bloklarla yapar: bir grup ağırlık bir ölçeği paylaşır, her ağırlık da küçük bir tamsayıya dönüşür. En yalını Q8_0’dır. Üçüncü tensör şöyle başlar:

```
00000d40: 011c 0052 7e6e 2bd3 9182 af02 547e 6d29  ...R~n+.....T~m)
```

İlk iki byte, 0x1C01, 16 bitlik bir kayan noktadır: ölçek, yaklaşık 0,00391. Ardından işaretli 32 byte gelir. İkincisi 0x52 = 82; demek ki o ağırlık 82 × 0,00391 = 0,3206. Paketlenmeden önceki değer 0,3221’di. Ödenen bedel bu küçük hatadır; karşılığında tensör, F32’nin yaklaşık dörtte biri kadar yer tutar.

| Tür | Bloktaki ağırlık | Bloktaki byte | Ağırlık başına bit |
| --- | --- | --- | --- |
| F16 | 1 | 2 | 16 |
| Q8_0 | 32 | 34 | 8,5 |
| Q5_K | 256 | 176 | 5,5 |
| Q4_K | 256 | 144 | 4,5 |
| Q2_K | 256 | 84 | 2,625 |

K türleri 256 ağırlığı bir arada paketler ve bloğun içindeki ölçekleri de 4 ile 8 bit arasında saklar. Q4_K_M’nin son harfi ayrı bir tür değildir. S, M ve L karışımların adıdır: tensörlerin çoğu Q4_K, önemli bazıları daha iyi bir tür alır. [llama.cpp’nin tablosuna](https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/README.md) göre Llama 3.1 8B, Q4_K_M ile ağırlık başına 4,89 bit tutar; bu da 4,9 GB eder.

Blok boyutları dosyayı denetlemeye de yarar. İlk tensörde 256 × 8 = 2.048 ağırlık, yani 144 byte’lık 8 blok vardır: 1.152 byte. İkinci tensörün kaydındaki ofset 1152’dir; hesap tutuyor.

## safetensors: 8 byte, JSON, sayılar

safetensors dosyası daha da yalındır. İmzası yoktur. İlk 8 byte, bir JSON metninin uzunluğudur:

```
00000000: 7801 0000 0000 0000 7b22 5f5f 6d65 7461  x.......{"__meta
00000010: 6461 7461 5f5f 223a 7b22 666f 726d 6174  data__":{"format
00000020: 223a 2270 7422 2c22 7469 746c 6522 3a22  ":"pt","title":"
00000030: 5469 6e79 2073 616d 706c 6522 7d2c 226d  Tiny sample"},"m
```

0x178, 376 demektir. Başlık 8. ofsetten 383. ofsete kadar sürer, veri 0x180 konumunda başlar. Her tensör şunun gibi bir üyedir:

```json
"model.layers.0.mlp.weight": {"dtype": "F16", "shape": [16, 16], "data_offsets": [576, 1088]}
```

İki ofset de başlığın sonundan sayılır. Tensör 0x180 + 576 = 0x3C0 konumundadır. 2 byte’lık 16 × 16 sayı 512 byte eder; 1088 − 576 da 512’dir. Tensörler arada boşluk bırakmadan art arda gelmeli, sonuncusu dosyanın bittiği yerde bitmelidir.

Sözcük dağarcığı ve ayarlar bu dosyada değil, yanındaki JSON dosyalarındadır.

## safetensors neden pickle’dan güvenli

Eski PyTorch dosyaları (`.pt`, `.bin`, `.ckpt`), Python’un nesne saklama yöntemi olan pickle’ı kullanır. Bir pickle, dosya okunurken çağrılacak bir fonksiyonun adını verebilir. [Python belgeleri](https://docs.python.org/3/library/pickle.html) modülün güvenli olmadığını, yalnızca güvenilen verinin açılması gerektiğini söyler. PyTorch 2.6, `torch.load` için kısıtlı bir kipi varsayılan yaptı.

safetensors dosyasında fonksiyon koyacak bir yer yoktur. Kütüphane ayrıca 100 MB’tan uzun başlığı, çakışan ofsetleri ve kullanılmayan byte’ları reddeder. GGUF’ta da yüklenirken çalışan bir kod yoktur; ama bir noktayı bilmek gerekir: sohbet şablonu, Jinja dilinde küçük bir programdır. 2024’te llama-cpp-python’daki bir açık, [CVE-2024-34359](https://www.cve.org/CVERecord?id=CVE-2024-34359), bir şablonun komut çalıştırmasına izin veriyordu.

## Modeli indirmeden meta veriyi okumak

İki format da açıklamayı başa koyar; bu yüzden dosyanın başı yeter. safetensors için 8 byte, sonra o sayı kadar byte okuyun. GGUF’ta meta veri, sözcük dağarcığı ve bütün tensör kayıtları birkaç megabyte tutar:

```bash
curl -L -r 0-49999999 -o head.gguf https://example.com/model.gguf
```

`head.gguf` dosyasını [GGUF sayfasında](/tr/gguf/) açın. Sayfa her anahtarı ve tensörü listeler, ağırlıkların eksik olduğunu da bildirir. 512 MB’a kadar olan dosyalar bütün olarak açılır.

## Sık sorulan sorular

### GGUF dosyası modelin tamamını içerir mi?

Çoğunlukla evet: ağırlıklar, sözcük dağarcığı ve ayarlar tek dosyadadır. Çok büyük modeller `00001-of-00003` gibi adlandırılan parçalara bölünür. Görüntü okuyan modeller, adı çoğunlukla `mmproj` ile başlayan ikinci bir dosya ister.

### Hangi kuantizasyonu seçmeliyim?

Belleğinize biraz pay bırakarak sığan en büyüğünü. Dosyanın boyutu, ağırlıkların isteyeceği belleğe yakındır. Birçok kişi Q4_K_M ile başlar; bit sayısı azaldıkça yer kazanılır, kalite düşer.

### safetensors dosyasını GGUF’a dönüştürebilir miyim?

Evet. llama.cpp’deki `convert_hf_to_gguf.py` betiği, safetensors dosyalarını ve yanlarındaki JSON dosyalarını okur. Ardından `llama-quantize` aracı Q4_K_M gibi daha küçük bir tür üretir.

### Q4 dosyasını özgün hâline geri çevirebilir miyim?

Hayır. Atılan bitler geri gelmez. Dosyayı F16’ya dönüştürmek onu büyütür, iyileştirmez.
