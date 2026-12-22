import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('Is a .xlsx file really a ZIP?', '.xlsx dosyası gerçekten bir ZIP mi?'),
    a: t(
      'Yes. It starts with PK 03 04 and holds XML parts: xl/workbook.xml with the sheet list, one xl/worksheets/sheetN.xml per sheet, styles and shared strings, plus [Content_Types].xml and relationships. The Contents tab on this page lists the parts, and Open shows the XML of one.',
      'Evet. PK 03 04 ile başlar ve XML parçaları taşır: sayfa listesiyle xl/workbook.xml, her sayfa için bir xl/worksheets/sheetN.xml, stiller ve paylaşılan dizeler, ayrıca [Content_Types].xml ve ilişkiler. Bu sayfadaki İçerik sekmesi parçaları listeler, Aç düğmesi birinin XML’ini gösterir.',
    ),
  },
  {
    q: t('Why is text not in the sheet XML?', 'Metin neden sayfa XML’inde değil?'),
    a: t(
      'A text cell has t="s" and its value is an index into xl/sharedStrings.xml, where every distinct string is stored once. Numbers and formulas (f elements) stay in the cell.',
      'Bir metin hücresinde t="s" bulunur ve değeri, her farklı dizenin bir kez saklandığı xl/sharedStrings.xml içine bir dizindir. Sayılar ve formüller (f öğeleri) hücrede kalır.',
    ),
  },
  {
    q: t('Does an .xlsx file store formula results?', '.xlsx dosyası formül sonuçlarını saklar mı?'),
    a: t(
      'Usually: a cell keeps the formula in f and the last computed value in v. Files written by libraries often have no cached value, so a viewer shows nothing until Excel recalculates.',
      'Genellikle: hücre formülü f içinde, son hesaplanan değeri v içinde tutar. Kütüphanelerin yazdığı dosyalarda çoğunlukla önbelleğe alınmış değer yoktur; bu yüzden görüntüleyici Excel yeniden hesaplayana kadar bir şey göstermez.',
    ),
  },
  {
    q: t('What is the difference between .xlsx and .xlsm?', '.xlsx ile .xlsm arasındaki fark nedir?'),
    a: t(
      'The same package, but .xlsm may contain macros in xl/vbaProject.bin, a binary VBA project, and declares a macro-enabled content type. An .xlsx must not hold macros.',
      'Aynı paket; ancak .xlsm, ikili bir VBA projesi olan xl/vbaProject.bin içinde makrolar barındırabilir ve makro etkin bir içerik türü bildirir. Bir .xlsx makro taşımamalıdır.',
    ),
  },
];
