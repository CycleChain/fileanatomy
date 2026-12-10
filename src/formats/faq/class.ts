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
];
