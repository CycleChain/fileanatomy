import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a PDF file?', 'Bir PDF dosyası nasıl tanınır?'),
    a: t(
      'A PDF begins with the header %PDF- (hex 25 50 44 46 2D) followed by the version, such as 1.7 or 2.0. The specification puts it at offset 0, although many readers also accept it a little later, within the first 1024 bytes.',
      'PDF, %PDF- başlığıyla (hex 25 50 44 46 2D) ve ardından gelen 1.7 ya da 2.0 gibi bir sürüm numarasıyla başlar. Spesifikasyon bunu ofset 0’a koyar; yine de birçok okuyucu başlığı ilk 1024 byte içinde biraz ileride de kabul eder.',
    ),
  },
  {
    q: t('What is the structure of a PDF file?', 'Bir PDF dosyasının yapısı nasıldır?'),
    a: t(
      'A PDF has four parts: the header, a body of numbered indirect objects (N G obj ... endobj), a cross-reference table giving each object’s byte offset, and a trailer. The file ends with startxref, the offset of the last cross-reference section, and %%EOF.',
      'PDF dört bölümden oluşur: başlık, numaralı dolaylı nesnelerden (N G obj ... endobj) oluşan gövde, her nesnenin byte ofsetini veren çapraz başvuru tablosu ve trailer. Dosya; son çapraz başvuru bölümünün ofsetini veren startxref ve %%EOF ile biter.',
    ),
  },
  {
    q: t('Why is the second line of a PDF full of strange characters?', 'PDF’in ikinci satırı neden garip karakterlerle dolu?'),
    a: t(
      'It is a comment with at least four bytes of value 128 or higher, which the specification calls for right after the header when the file contains binary data. It makes file transfer programs treat the file as binary rather than text, so they do not alter line endings.',
      'Bu, dosya ikili veri içerdiğinde spesifikasyonun başlığın hemen ardına koyulmasını öngördüğü, değeri 128 veya üstü en az dört byte taşıyan bir yorum satırıdır. Dosya aktarım programlarının dosyayı metin değil ikili veri saymasını, dolayısıyla satır sonlarına dokunmamasını sağlar.',
    ),
  },
  {
    q: t('How does the cross-reference table work, and what limits does it set?', 'Çapraz başvuru tablosu nasıl çalışır, ne gibi sınırlar koyar?'),
    a: t(
      'Each entry is exactly 20 bytes: a 10-digit byte offset, a space, a 5-digit generation number, a space, n (in use) or f (free), and a 2-byte end of line. The 10-digit offset caps a classic table at 9,999,999,999 bytes; PDF 1.5 added cross-reference streams, whose binary fields are big-endian.',
      'Her girdi tam 20 byte’tır: 10 haneli byte ofseti, bir boşluk, 5 haneli generation numarası, bir boşluk, n (kullanımda) veya f (boş) ve 2 byte’lık satır sonu. 10 haneli ofset klasik tabloyu 9.999.999.999 byte ile sınırlar; PDF 1.5 ile gelen çapraz başvuru akışlarının ikili alanları big-endian’dır.',
    ),
  },
  {
    q: t('Does a PDF have a checksum?', 'PDF’te sağlama toplamı var mı?'),
    a: t(
      'No, the format has no built-in checksum. Damage shows up as cross-reference offsets that do not point at the right object; integrity protection comes from a digital signature, whose /ByteRange lists the bytes the signature covers.',
      'Hayır, formatta yerleşik bir sağlama toplamı yoktur. Bozulma, doğru nesneyi göstermeyen çapraz başvuru ofsetleriyle kendini belli eder; bütünlük koruması ise imzalanan byte’ları /ByteRange ile belirten dijital imzadan gelir.',
    ),
  },
  {
    q: t('What are the PDF versions and incremental updates?', 'PDF sürümleri ve artımlı güncellemeler nedir?'),
    a: t(
      'Versions run from 1.0 to 1.7 (standardised as ISO 32000-1 in 2008) and 2.0 (ISO 32000-2); PDF/A and PDF/X are restricted subsets for archiving and print. An incremental update appends new objects, a new cross-reference section and a new trailer to the end of the file, so one file can contain several %%EOF markers.',
      'Sürümler 1.0’dan 1.7’ye (2008’de ISO 32000-1 olarak standartlaştı) ve 2.0’a (ISO 32000-2) uzanır; PDF/A ve PDF/X arşivleme ve baskı için kısıtlanmış alt kümelerdir. Artımlı güncelleme dosyanın sonuna yeni nesneler, yeni bir çapraz başvuru bölümü ve yeni bir trailer ekler; bu yüzden bir dosyada birden çok %%EOF bulunabilir.',
    ),
  },
  {
    q: t('What usually breaks in a PDF?', 'PDF’te en sık ne bozulur?'),
    a: t(
      'A truncated download loses the trailer, startxref and %%EOF, and editing a file with a tool that changes line endings shifts every byte offset. The PDF standard lets a reader then rebuild the cross-reference table by scanning the file for objects. Acrobat, pdf.js and qpdf do this, and qpdf prints a warning.',
      'Yarım kalmış bir indirme trailer’ı, startxref’i ve %%EOF’u kaybeder; satır sonlarını değiştiren bir araçla düzenlemek ise tüm byte ofsetlerini kaydırır. PDF standardı bu durumda okuyucunun dosyadaki nesneleri tarayarak çapraz başvuru tablosunu yeniden kurmasına izin verir. Acrobat, pdf.js ve qpdf bunu yapar, qpdf ayrıca bir uyarı yazar.',
    ),
  },
  {
    q: t('Can I inspect a PDF on this site?', 'Bir PDF’i bu sitede inceleyebilir miyim?'),
    a: t(
      'Yes: open it here to see the header, every object, stream, cross-reference entry and trailer mapped to its bytes, with the xref and startxref offsets checked. The file never leaves your browser. Stream filters such as FlateDecode are not decoded, so compressed content, object streams and xref streams show as raw data.',
      'Evet: dosyayı burada açın; başlık, her nesne, akış, çapraz başvuru girdisi ve trailer byte’larıyla eşlenir, xref ve startxref ofsetleri denetlenir. Dosya tarayıcınızdan hiç çıkmaz. FlateDecode gibi akış filtreleri çözülmez; bu yüzden sıkıştırılmış içerik, nesne akışları ve xref akışları ham veri olarak görünür.',
    ),
  },
];
