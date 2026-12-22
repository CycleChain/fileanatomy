import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('Is a .docx file really a ZIP?', '.docx dosyası gerçekten bir ZIP mi?'),
    a: t(
      'Yes. It starts with PK 03 04 like any ZIP, and renaming it to .zip lets you open the XML parts. On this page you need no renaming: press Open next to a part in the Contents tab. The Office Open XML standard (ECMA-376) calls this layout the Open Packaging Conventions.',
      'Evet. Her ZIP gibi PK 03 04 ile başlar; uzantısını .zip yaparsanız XML parçalarını açabilirsiniz. Bu sayfada adını değiştirmeniz gerekmez: İçerik sekmesinde bir parçanın yanındaki Aç düğmesine basın. Office Open XML standardı (ECMA-376) bu düzene Open Packaging Conventions der.',
    ),
  },
  {
    q: t('Where is the text of a Word document?', 'Word belgesinin metni nerede?'),
    a: t(
      'In word/document.xml, compressed with DEFLATE. Inside, each paragraph is a w:p element, each run of text with the same formatting a w:r, and the characters sit in w:t elements.',
      'DEFLATE ile sıkıştırılmış word/document.xml içinde. İçeride her paragraf bir w:p öğesi, aynı biçimlendirmeye sahip her metin parçası bir w:r öğesidir; karakterler w:t öğelerinde durur.',
    ),
  },
  {
    q: t('How does Word find the main document part?', 'Word ana belge parçasını nasıl bulur?'),
    a: t(
      'It reads _rels/.rels, the package relationships, and follows the officeDocument relationship to word/document.xml. [Content_Types].xml gives the content type of every part.',
      'Paket ilişkileri olan _rels/.rels dosyasını okur ve officeDocument ilişkisini izleyerek word/document.xml’e ulaşır. [Content_Types].xml her parçanın içerik türünü verir.',
    ),
  },
  {
    q: t('Where are the author and the dates stored?', 'Yazar ve tarihler nerede saklanır?'),
    a: t(
      'In docProps/core.xml as Dublin Core elements (dc:creator, dcterms:created, dcterms:modified), and the saving application in docProps/app.xml. To read them here, press Open next to these parts in the Contents tab. Removing personal information clears these parts.',
      'docProps/core.xml içinde Dublin Core öğeleri (dc:creator, dcterms:created, dcterms:modified) olarak; kaydeden uygulama ise docProps/app.xml içinde. Burada okumak için İçerik sekmesinde bu parçaların yanındaki Aç düğmesine basın. Kişisel bilgileri kaldırmak bu parçaları temizler.',
    ),
  },
];
