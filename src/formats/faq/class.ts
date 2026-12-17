import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a Java class file?', 'Bir Java class dosyası nasıl tanınır?'),
    a: t(
      'A class file starts at offset 0 with the 4-byte magic number CA FE BA BE. It is followed by the 2-byte minor_version at offset 4 and the 2-byte major_version at offset 6.',
      'Class dosyası ofset 0’da 4 byte’lık CA FE BA BE imzasıyla başlar. Ardından ofset 4’te 2 byte’lık minor_version, ofset 6’da 2 byte’lık major_version gelir.',
    ),
  },
  {
    q: t('Which Java version does a class file need?', 'Bir class dosyası hangi Java sürümünü ister?'),
    a: t(
      'The major_version tells you: 52 is Java 8, 55 is Java 11, 61 is Java 17 and 65 is Java 21; from Java 5 on, the release number is major_version minus 44. Since Java 12 (major_version 56), a minor_version of 0xFFFF marks a class compiled with preview features, which runs only on that exact release with --enable-preview.',
      'Bunu major_version söyler: 52 Java 8, 55 Java 11, 61 Java 17, 65 ise Java 21 demektir; Java 5’ten itibaren sürüm numarası major_version eksi 44’tür. Java 12’den (major_version 56) beri minor_version 0xFFFF ise sınıf önizleme özellikleriyle derlenmiştir ve yalnızca tam o sürümde --enable-preview ile çalışır.',
    ),
  },
  {
    q: t('What is the overall structure of a class file?', 'Class dosyasının genel yapısı nasıldır?'),
    a: t(
      'After the header comes the constant pool, then access_flags, this_class, super_class and the interfaces list, then the fields, the methods and finally the class attributes. Every count is a 2-byte field placed right before its table, and there is no padding or alignment.',
      'Başlıktan sonra constant pool, ardından access_flags, this_class, super_class ve arayüz listesi, sonra alanlar, metotlar ve en sonda sınıf öznitelikleri gelir. Her tablonun önünde 2 byte’lık bir sayaç bulunur; dosyada dolgu ya da hizalama yoktur.',
    ),
  },
  {
    q: t('What byte order and size limits does the format have?', 'Formatın byte sırası ve boyut sınırları nelerdir?'),
    a: t(
      'All multi-byte values are big-endian. The counts are 2-byte values, so constant_pool_count is at most 65,535 (index 0 is unused and Long and Double take two slots each) and a class has at most 65,535 fields and 65,535 methods; a method’s code_length must also be below 65,536 bytes.',
      'Çok byte’lı tüm değerler big-endian’dır. Sayaçlar 2 byte olduğundan constant_pool_count en fazla 65.535 olabilir (0 numaralı yuva kullanılmaz, Long ve Double ikişer yuva kaplar) ve bir sınıfta en fazla 65.535 alan ile 65.535 metot bulunur; bir metodun code_length değeri de 65.536 byte’ın altında olmalıdır.',
    ),
  },
  {
    q: t('Does a class file have a checksum?', 'Class dosyasında sağlama toplamı var mı?'),
    a: t(
      'No. The JVM checks structure while loading and runs the bytecode verifier, using the StackMapTable attribute for class files of version 50 and later. Tamper protection comes from signing the JAR that contains the class, not from the class file itself.',
      'Hayır. JVM yükleme sırasında yapıyı denetler ve bytecode doğrulayıcısını çalıştırır; 50 ve sonraki sürümlerde bunun için StackMapTable özniteliğini kullanır. Değişikliğe karşı koruma class dosyasından değil, onu içeren JAR’ın imzalanmasından gelir.',
    ),
  },
  {
    q: t('How is a class file different from a Mach-O universal binary that also starts with CA FE BA BE?', 'CA FE BA BE ile başlayan Mach-O universal binary’den class dosyası nasıl ayrılır?'),
    a: t(
      'Both use the same magic. In a Mach-O fat binary the next 4 bytes are the number of architectures, a small number, while in a class file they hold minor_version and a major_version of 45 or more, which is how tools such as file tell them apart.',
      'İkisi de aynı imzayı kullanır. Mach-O fat binary’de sonraki 4 byte mimari sayısıdır ve küçük bir değerdir; class dosyasında ise bu byte’lar minor_version ile 45 veya daha büyük bir major_version taşır. file gibi araçlar ikisini böyle ayırt eder.',
    ),
  },
  {
    q: t('What usually goes wrong with class files?', 'Class dosyalarında en sık ne bozulur?'),
    a: t(
      'The most common error is UnsupportedClassVersionError: the class was compiled for a newer Java than the runtime. A truncated or damaged file gives ClassFormatError, and bytecode that breaks the type rules gives VerifyError.',
      'En yaygın hata UnsupportedClassVersionError’dır: sınıf, çalışma ortamından daha yeni bir Java için derlenmiştir. Kesilmiş ya da bozulmuş bir dosya ClassFormatError, tür kurallarını çiğneyen bytecode ise VerifyError verir.',
    ),
  },
  {
    q: t('Can I inspect a class file on this site?', 'Bir class dosyasını bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here and every constant pool entry, field, method and attribute is mapped to its bytes, with references resolved to text. The file never leaves your browser. Bytecode is shown as raw bytes, not disassembled, and attributes other than Code, ConstantValue, SourceFile, Signature and LineNumberTable appear as a single field.',
      'Evet: dosyayı burada açın; her constant pool girdisi, alan, metot ve öznitelik byte’larıyla eşlenir, referanslar metne çözülür. Dosya tarayıcınızdan hiç çıkmaz. Bytecode komutlara ayrıştırılmaz, ham byte olarak gösterilir; Code, ConstantValue, SourceFile, Signature ve LineNumberTable dışındaki öznitelikler tek bir alan olarak görünür.',
    ),
  },
  {
    q: t('What are all the Java class file major versions?', 'Java class dosyasının tüm major sürümleri nelerdir?'),
    a: t(
      'major_version 45 is JDK 1.0 and 1.1, 46 is 1.2, 47 is 1.3, 48 is 1.4, 49 is Java 5, 50 is Java 6, 51 is Java 7 and 52 is Java 8. From there each release adds one: 53 is Java 9, 54 is 10, 55 is 11, 56 is 12, 57 is 13, 58 is 14, 59 is 15, 60 is 16, 61 is 17, 62 is 18, 63 is 19, 64 is 20, 65 is 21, 66 is 22, 67 is 23, 68 is 24 and 69 is 25. The long-term support releases 8, 11, 17, 21 and 25 are 52, 55, 61, 65 and 69. A JVM loads every version up to its own, so a Java 21 runtime runs classes from 45 to 65.',
      'major_version 45 JDK 1.0 ve 1.1, 46 1.2, 47 1.3, 48 1.4, 49 Java 5, 50 Java 6, 51 Java 7, 52 ise Java 8 demektir. Sonrasında her sürüm bir ekler: 53 Java 9, 54 10, 55 11, 56 12, 57 13, 58 14, 59 15, 60 16, 61 17, 62 18, 63 19, 64 20, 65 21, 66 22, 67 23, 68 24 ve 69 25’tir. Uzun süreli destek sürümleri olan 8, 11, 17, 21 ve 25’in karşılığı 52, 55, 61, 65 ve 69’dur. Bir JVM kendi sürümüne kadar tüm sürümleri yükler; bu yüzden Java 21 çalışma ortamı 45’ten 65’e kadar sınıfları çalıştırır.',
    ),
  },
  {
    q: t('How do I check the version of a class file?', 'Bir class dosyasının sürümünü nasıl kontrol ederim?'),
    a: t(
      'Read bytes 4 to 7: the first two are minor_version and the next two are major_version, both big-endian. This site’s sample starts CA FE BA BE 00 00 00 3D, so major_version is 0x3D = 61, which is Java 17. On the command line, javap -v MyClass.class prints "major version: 61", and the file command reports "version 61.0". To target an older runtime, compile with javac --release and the release number, for example --release 11 for major_version 55.',
      '4–7 arası byte’ları okuyun: ilk ikisi minor_version, sonraki ikisi major_version’dır ve ikisi de big-endian’dır. Bu sitenin örneği CA FE BA BE 00 00 00 3D ile başlar; major_version 0x3D = 61, yani Java 17’dir. Komut satırında javap -v MyClass.class "major version: 61" yazar, file komutu da "version 61.0" bildirir. Daha eski bir çalışma ortamını hedeflemek için javac --release ve sürüm numarasıyla derleyin; örneğin major_version 55 için --release 11.',
    ),
  },
  {
    q: t('How is the Java byte type stored in a class file?', 'Java byte türü class dosyasında nasıl saklanır?'),
    a: t(
      'In descriptors a byte is B and a byte array is [B, so a method void f(byte[] b) has the descriptor ([B)V. A static final byte constant is stored as a CONSTANT_Integer (tag 3) in the constant pool, because the class file has no separate byte constant. In bytecode, bipush (0x10) pushes a signed 8-bit immediate, newarray (0xBC) with type code 8 creates a byte[], and baload (0x33) and bastore (0x54) read and write its elements.',
      'Tanımlayıcılarda byte B, byte dizisi ise [B ile gösterilir; bu yüzden void f(byte[] b) metodunun tanımlayıcısı ([B)V olur. static final bir byte sabiti constant pool’da CONSTANT_Integer (etiket 3) olarak saklanır, çünkü class dosyasında ayrı bir byte sabiti türü yoktur. Bytecode’da bipush (0x10) işaretli 8 bitlik bir anlık değeri yığına koyar, tür kodu 8 ile newarray (0xBC) bir byte[] oluşturur, baload (0x33) ve bastore (0x54) ise öğelerini okuyup yazar.',
    ),
  },
];
