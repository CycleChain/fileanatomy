---
title: CDCDCDCD, FDFDFDFD ve BAADF00D bellekte ne demek?
description: CDCDCDCD hiç yazılmamış heap belleği, FDFDFDFD koruma, DDDDDDDD serbest bırakılmış bellektir. Her değeri hangi araç yazar, hangi hatayı gösterir?
date: 2026-12-28
tags: bellek dolgu desenleri, hata ayıklama, CDCDCDCD, BAADF00D, başlatılmamış bellek
formats: pe
---

`CDCDCDCD`, bir Microsoft hata ayıklama (debug) derlemesinin ayırdığı ve programınızın henüz yazmadığı heap belleğidir. `CCCCCCCC` aynı şeyin yığındaki (stack) karşılığıdır. `FDFDFDFD` heap bloğunun yanındaki korumadır, `DDDDDDDD` ve `FEEEFEEE` serbest bırakılmış bellektir, `BAADF00D` ise Windows heap'inden gelen başlatılmamış bellektir. Hiçbiri veri değildir. Bunları bir hata ayıklama aracı yazar; amaç, hatanın erken ve her seferinde aynı biçimde ortaya çıkmasıdır.

## Başvuru tablosu

| Değer | Kim yazar | Ne demek | İlk şüpheli |
|---|---|---|---|
| [`CDCDCDCD`](/tr/pattern/#cdcdcdcd) | Microsoft C çalışma zamanı, hata ayıklama heap'i | `malloc` ya da `new` ile ayrılmış, henüz yazılmamış | hiç atanmamış bir alan |
| [`CCCCCCCC`](/tr/pattern/int3-padding/) | Microsoft derleyicisi, `/RTCs` | henüz yazılmamış yerel değişken | hiç atanmamış bir yerel değişken |
| [`FDFDFDFD`](/tr/pattern/#fdfdfdfd) | Microsoft C çalışma zamanı, hata ayıklama heap'i | koruma; her bloğun önünde 4, arkasında 4 byte | tamponun hemen dışını okuma |
| [`DDDDDDDD`](/tr/pattern/#dddddddd) | Microsoft C çalışma zamanı, hata ayıklama heap'i | `free` ya da `delete` ile serbest bırakılmış blok | serbest bırakıldıktan sonra kullanım |
| [`FEEEFEEE`](/tr/pattern/#feeefeee) | Windows heap'i, hata ayıklama kipi | `HeapFree` ile serbest bırakılmış blok | serbest bırakıldıktan sonra kullanım |
| [`ABABABAB`](/tr/pattern/#abababab) | Windows heap'i, hata ayıklama kipi | bloğun arkasındaki koruma | bloğun sonundan ötesini okuma |
| [`BAADF00D`](/tr/pattern/#baadf00d) | Windows heap'i, hata ayıklama kipi | `HeapAlloc` ile ayrılmış, henüz yazılmamış | hiç atanmamış bir alan |
| [`DEADBEEF`](/tr/pattern/#deadbeef) | tek bir araç değil; Solaris çekirdek ayırıcısı bunlardan biri | Solaris'te serbest bırakılmış tampon; başka yerde yazan kişi ne seçtiyse o | kaynak kodda bu değeri arayın |
| `BADDCAFE` | Solaris çekirdek ayırıcısı | ayrılmış, henüz yazılmamış | hiç atanmamış bir alan |
| `EDEDEDED` | Microsoft C çalışma zamanı, hata ayıklama derlemesinde `_aligned_malloc` | hizalı bloğun önündeki koruma; eski sürümler `BD` kullanırdı | bloğun başından öncesine yazma |
| `C0C0C0C0`, `E0E0E0E0` | Windows page heap (Application Verifier), tam ve hafif kip | ayrılmış, henüz yazılmamış | hiç atanmamış bir alan |
| `F0F0F0F0` | Windows page heap | serbest bırakılmış blok | serbest bırakıldıktan sonra kullanım |
| `BEBEBEBE` | AddressSanitizer | ayrılmış, henüz yazılmamış; varsayılan olarak yalnızca ilk 4.096 byte | hiç atanmamış bir alan |
| `AAAAAAAA` | 64 bit hedeflerde Clang `-ftrivial-auto-var-init=pattern`; macOS `MallocScribble` ya da eski sürümlerde `MallocPreScribble` | henüz yazılmamış tamsayı ya da işaretçi türünde yerel değişken (Clang) ya da heap bloğu (macOS) | hiç atanmamış bir değer |
| `55555555` | macOS `MallocScribble` | serbest bırakılmış blok; küçük bloklarda bunun yerine sıfır görünebilir | serbest bırakıldıktan sonra kullanım |
| `6B6B6B6B` | Linux çekirdeğinin slab ayırıcısı, zehirleme (poisoning) açıkken | serbest bırakılmış ya da yeni ayrılıp henüz yazılmamış nesne; son byte'ı `A5` olur | serbest bırakıldıktan sonra kullanım ya da hiç atanmamış bir alan |

Microsoft çalışma zamanının değerleri [hata ayıklama heap'i belgesinde](https://learn.microsoft.com/en-us/cpp/c-runtime-library/crt-debug-heap-details), page heap değerleri [Application Verifier kılavuzunda](https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/application-verifier-debugging-application-verifier-stops) yazar. Solaris'in hata ayıklayıcı kılavuzu [`DEADBEEF`](https://docs.oracle.com/cd/E19683-01/806-6545/casestudy-25/index.html) ve [`BADDCAFE`](https://docs.oracle.com/en/operating-systems/solaris/oracle-solaris/11.4/mdb-guide/uninitialized-data-0xbaddcafe.html) değerlerini açıklar. Windows heap'inin değerlerini listeleyen bir Microsoft sayfası bulamadık. [Heap hata ayıklamasını anlatan bir kitap bölümü](https://www.informit.com/articles/article.aspx?p=1081496&seqNum=2) `BAADF00D` ve `FEEEFEEE` değerlerini gösterir.

Linux'taki glibc'nin sabit bir değeri yoktur. `glibc.malloc.perturb` ayarına 1 ile 255 arasında bir sayı verirseniz `free` belleği o byte ile, `malloc` ise o byte'ın bit bit tersiyle doldurur. glibc, serbest bırakılan bloğun bu değeri koruyacağına söz vermez.

## Bir heap bloğunun ömrü

Hata ayıklama derlemesinde bir blok şu durumlardan geçer. Aşağıdaki byte'lar belgelenmiş kurallara göre **örnek olarak kurulmuştur**, gerçek bir dökümden alınmamıştır. Program `malloc(10)` çağırır:

```
malloc(10) sonrası    FD FD FD FD | CD CD CD CD CD CD CD CD CD CD | FD FD FD FD
strcpy "Hi" sonrası   FD FD FD FD | 48 69 00 CD CD CD CD CD CD CD | FD FD FD FD
free sonrası          DD DD DD DD | DD DD DD DD DD DD DD DD DD DD | DD DD DD DD
```

Çalışma zamanı, blok serbest bırakılırken korumalara bakar. Biri artık `FD` değilse heap bozulması bildirir. Bildirim `free` sırasında gelir; yani zararı veren yazma daha önce olmuştur.

C çalışma zamanı Windows heap'inin üstünde durur ve Windows heap'inin kendi değerleri vardır. Hata ayıklama kipi açıksa `HeapAlloc` ile alınan blok `BAADF00D` ile başlar. Çalışma zamanı size verdiği kısmın üzerine sonra `CD` yazar. Bu yüzden hata ayıklama derlemesinde `malloc` `CDCDCDCD` gösterir, doğrudan `HeapAlloc` ise `BAADF00D`. `free` çağrısında çalışma zamanı `DD` yazıp bloğu geri verir; Windows heap'i de bunun üzerine `FEEEFEEE` yazabilir. İkisinin anlamı aynıdır: blok artık sizin değildir.

`calloc` ve `HEAP_ZERO_MEMORY` ile çağrılan `HeapAlloc` sıfır döndürür; onlarda "henüz yazılmamış" değerlerinin hiçbiri görünmez.

## Yığın: CCCCCCCC

`/RTC1`'in parçası olan `/RTCs` derleyici seçeneği, fonksiyon başlarken yığın çerçevesini `CC` ile doldurur. -858993460 olarak görünen bir yerel değişkene hiç değer atanmamıştır. Aynı seçenek yerel dizilerin çevresine de `CC` byte'ları koyar ve fonksiyon dönerken bunları denetler.

`CC`'nin ikinci bir anlamı vardır. x86'nın kesme noktası komutu INT3'tür; derleyiciler ve bağlayıcılar (linker) bunu fonksiyonların arasında [dolgu](/tr/glossary/padding/) olarak kullanır. Aşağıdaki **gerçek bir dökümdür** ve bu sitenin örnek dosyalarından birinden, 32 bitlik küçük bir Windows programından alınmıştır:

```
00000420: a100 3040 008d 4801 890d 0030 4000 83c0  ..0@..H....0@...
00000430: 05c3 cccc cccc cccc cccc cccc cccc cccc  ................
00000440: cccc cccc cccc cccc cccc cccc cccc cccc  ................
```

0x431 ofsetindeki `C3` dönüş komutudur. Ardından gelen `CC` dizisi dolgudur, hata değildir. Kod [bölümünde](/tr/glossary/section/) `CC` olağandır. Bir değişkende ise başlatılmamış yerel değişken demektir.

## Değer bir erişim ihlalinde görünürse

`0xCDCDCDCD` adresinde çökme, programın bir dolgu değerini işaretçi olarak kullandığını gösterir. İşaretçinin kendisi, kimsenin değer atamadığı bir bellekten okunmuştur. Yani hata, çöken satırda değildir. İşaretçinin yazılması gereken yerdedir.

1. **En yakın dolgu değerini bulun.** Adres çoğu zaman biraz daha büyüktür, çünkü kod bir yapının üyesini okumuştur. `0xCDCDCDD5`, `0xCDCDCDCD` + 8'dir: işaretçisi hiç atanmamış bir nesnenin 8. ofsetindeki üye. `0xDDDDDDE1` de `0xDDDDDDDD` + 4'tür.
2. **Durumu değerden okuyun.** `CD`, `CC` ve `BAADF00D` "hiç atanmadı" der. `DD` ve `FEEEFEEE` "çoktan serbest bırakıldı" der.
3. **Buna uyan kodu arayın.** "Hiç atanmadı" için kurucu fonksiyona ya da yapıyı doldurması gereken fonksiyona ve onun başarısız olup olmadığına bakın. "Serbest bırakıldı" için nesnenin işaretçisini elinde tutmaya devam eden ikinci bir sahip arayın.
4. **`FDFDFDFD` ve `ABABABAB` için dizi indisini denetleyin.** Program, bloğun hemen dışından bir işaretçi ya da sayı okumuştur. `<` yerine `<=` yazılmış bir döngü bunun klasik örneğidir.

32 bit bir programda adres alanı normalde 2 GB'ta biter ve tablodaki Windows değerlerinin hepsi bunun üstündedir. Bu yüzden erişim hemen başarısız olur. `/LARGEADDRESSAWARE` ile bağlanmış 32 bit bir program, 64 bit Windows'ta 4 GB'a kadar kullanabilir. Orada böyle bir adres gerçek belleğe denk gelebilir ve program yanlış veriyle çalışmayı sürdürebilir.

64 bit bir programda işaretçi `0xCDCDCDCDCDCDCDCD` olur. Bu geçerli bir x64 adresi değildir ve işlemci hangi adres olduğunu bildirmez. Windows bu durumda adresi genellikle `0xFFFFFFFFFFFFFFFF` olarak gösterir. Dolgu değerini bulmak için yazmaçlara (register) bakın.

## Aynı byte'lar sayı olarak

Dolgu değeri her zaman hex olarak görünmez. İzleme penceresinde ya da günlükte tuhaf bir sayı olarak çıkabilir. Bunları bir betikle hesapladık; double sütununda desen iki kez, yani 8 byte olarak kullanıldı. Sayılar, hata ayıklayıcının gösterdiği gibi ondalık noktayla yazılmıştır.

| Değer | İşaretli 32 bit | İşaretsiz 32 bit | Float | Double |
|---|---|---|---|---|
| `CDCDCDCD` | -842150451 | 3452816845 | -431602080 | -6.2774385622041925e+66 |
| `CCCCCCCC` | -858993460 | 3435973836 | -107374176 | -9.255963134931783e+61 |
| `FDFDFDFD` | -33686019 | 4261281277 | -4.2201683e+37 | -7.845911676394542e+298 |
| `DDDDDDDD` | -572662307 | 3722304989 | -1.9983972e+18 | -1.4568159901474629e+144 |
| `FEEEFEEE` | -17891602 | 4277075694 | -1.5883997e+38 | -2.6569842580370804e+303 |
| `ABABABAB` | -1414812757 | 2880154539 | -1.2197928e-12 | -2.5301706769843864e-98 |
| `BAADF00D` | -1163005939 | 3131961357 | -0.0013270393 | -4.8366978272229995e-26 |
| `DEADBEEF` | -559038737 | 3735928559 | -6.2598534e+18 | -1.1885959257070704e+148 |

En yüksek bitleri 1 olduğu için hepsi işaretli tamsayı olarak negatiftir. Doldurulmuş bir `short`, `CDCD` için -12851, `CCCC` için -13108 olur.

Metin gibi de görünebilirler. UTF-16 olarak okunan `CD CD`, Korece 췍 hecesidir. Bunlardan oluşan bir metin, [kimsenin doldurmadığı bir heap tamponudur](https://devblogs.microsoft.com/oldnewthing/20191007-00/?p=102968). Çince GBK kodlamasında `CC CC` 烫, `CD CD` ise 屯 karakteridir.

## Byte sırası: 0D F0 AD BA

Aynı byte'ın tekrarından oluşan desen her sırada aynı görünür. `BAADF00D`, `FEEEFEEE` ve `DEADBEEF` öyle değildir. x86 ve x64 düşük byte'ı önce saklar; bu yüzden hex dökümünde `0D F0 AD BA`, `EE FE EE FE` ve `EF BE AD DE` görürsünüz. Bir dökümde ya da dosyada ararken iki sırayı da arayın. Nedenini [endianness maddesi](/tr/glossary/endianness/) anlatır.

## Sürüm derlemesi bunları neden göstermez

Doldurma zaman alır, bu yüzden kapatılır.

- **`CD`, `DD` ve `FD`**, C çalışma zamanının hata ayıklama sürümünden gelir. Sürüm (release) derlemesi öteki sürümü bağlar; onun `malloc`'u belleği doldurmaz.
- Yığındaki **`CC`**, eniyilemeyle birlikte kullanılamayan `/RTC` seçeneğinden gelir.
- **`BAADF00D`, `FEEEFEEE` ve `ABABABAB`** derlemeye bağlı değildir. Sürecin nasıl başlatıldığına bağlıdır. Windows, [hata ayıklayıcının başlattığı](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/debugging-a-user-mode-process-using-cdb) süreçlerde hata ayıklama heap'ini kullanır. Bu yüzden bir sürüm derlemesi, WinDbg içinde başlatılınca bunları gösterebilir, sonradan bağlanınca göstermez. `_NO_DEBUG_HEAP=1` ortam değişkeni bunları kapatır. Visual Studio [2015 sürümünden beri varsayılan olarak kapalı tutar](https://devblogs.microsoft.com/cppblog/c-debugging-improvements-in-visual-studio-14/).

Hata, sürüm derlemesinde de durur. Değişken o zaman bellekte önceden ne varsa onu taşır: çoğu zaman sıfır, bazen eski bir işaretçi. Bir programın bir derlemede çalışıp ötekinde çökmesinin nedenlerinden biri budur.

## Byte'lar kaydedilmiş bir dosyadaysa

Bir dosyada `CD` dizisi ya da `0D F0 AD BA` bulursanız, dosyayı yazan program büyük olasılıkla hiç değer atamadığı bir belleği kaydetmiştir. Sık görülen neden, bir yapıyı tek seferde yazmaktır. Bu örnek **kurulmuştur**. Yapı bir yerel değişkendir; içinde 1 byte'lık bir etiket ve 4 byte'lık bir boyut vardır. Derleyici ikisinin arasına 3 byte [hizalama](/tr/glossary/alignment/) dolgusu koyar:

```
hata ayıklama derlemesi   41 CC CC CC 05 00 00 00
                          etiket |dolgu| boyut = 5
```

Dosya yine açılır, çünkü okuyan program dolguyu atlar. Asıl risk sürüm derlemesindedir. Orada bu 3 byte `CC` değildir, o bellekte önceden ne varsa odur. Bu, bir dosya yolunun, bir anahtarın ya da başka bir belgenin parçası olabilir. Bu bir bilgi sızıntısıdır. Nedeni, [CWE-908, başlatılmamış kaynağın kullanımı](https://cwe.mitre.org/data/definitions/908.html) olarak listelenir. Tanınmış araçlarda da olmuştur. Microsoft 2018'de [CVE-2018-1037](https://www.cve.org/CVERecord?id=CVE-2018-1037) açığını kapattı: Visual Studio, başlatılmamış belleğin küçük parçalarını PDB dosyalarına yazıyordu.

Dolgu değerini yararlı bir uyarı sayın. Sızacak byte'ların tam yerini gösterir. Çözüm, tamponu önce `memset` ya da `calloc` ile temizlemek veya her alanı ayrı ayrı yazmaktır.

Hata bildirmeden önce tesadüfü eleyin:

- **Uzunluk.** Dört byte, sıkıştırılmış veride tesadüfen çıkabilir. Uzun bir dizi ya da alan sınırlarında başlayıp biten bir dizi daha güçlü kanıttır.
- **Yer.** Koddaki `CC` dolgudur. Sıkıştırılmamış bir görselde `CD` dizisi gri bir alan olabilir.
- **Amaç.** Bazı programlar `DEADBEEF`'i bilerek, işaret ya da test değeri olarak yazar.

Byte'ların hangi alanda durduğunu görmek için dosyayı bu sitede açın; dosya tarayıcınızdan çıkmaz. [Desen listesi](/tr/pattern/) öteki yaygın değerleri, [sihirli sayılar yazısı](/tr/blog/magic-numbers/) ise gerçekten bir formatı adlandıran değerleri anlatır.

## Sık sorulan sorular

### 0xCDCDCDCD ne demek?

Bir Microsoft hata ayıklama derlemesinde ayrılmış ve hiç yazılmamış heap belleğidir. İşaretçi ya da sayı olarak görünüyorsa, kodun bir yeri, değeri atanmadan kullanmıştır.

### 0xFDFDFDFD ne demek?

Microsoft hata ayıklama heap'inin her bloğun hemen önüne ve arkasına koyduğu korumadır. Programınız bunu okuyorsa bloğun dışını okumuştur. Üzerine yazarsa, çalışma zamanı blok serbest bırakılırken heap bozulması bildirir.

### BAADF00D ile CDCDCDCD arasındaki fark nedir?

İkisi de "ayrıldı ama yazılmadı" demektir. `CDCDCDCD`, `malloc` ve `new` yoluyla C çalışma zamanının hata ayıklama sürümünden gelir. `BAADF00D` ise bir alttaki Windows heap'inden, `HeapAlloc` yoluyla ve heap hata ayıklama kipindeyken gelir.

### DEADBEEF zararlı yazılım işareti mi?

Hayır. Birçok programcının işaret olarak seçtiği, okunabilen bir hex sayıdır. Hiçbir dosya formatını ve tek bir aracı göstermez; anlamı onu yazan programa bağlıdır.
