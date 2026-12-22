import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('Is a .pptx file really a ZIP?', '.pptx dosyası gerçekten bir ZIP mi?'),
    a: t(
      'Yes. It starts with PK 03 04 and holds ppt/presentation.xml, one ppt/slides/slideN.xml per slide, slide layouts, slide masters, themes and media.',
      'Evet. PK 03 04 ile başlar ve ppt/presentation.xml, her slayt için bir ppt/slides/slideN.xml, slayt düzenleri, slayt asılları, temalar ve medya taşır.',
    ),
  },
  {
    q: t('Why does a one-slide .pptx contain so many files?', 'Tek slaytlık bir .pptx neden bu kadar çok dosya içerir?'),
    a: t(
      'Every slide links to a layout and every layout to a master, and the default template ships eleven layouts. Each part also has a relationships file in a _rels folder.',
      'Her slayt bir düzene, her düzen de bir asıla bağlanır ve varsayılan şablon on bir düzenle gelir. Her parçanın ayrıca bir _rels klasöründe ilişkiler dosyası vardır.',
    ),
  },
  {
    q: t('Where are images in a presentation stored?', 'Sunumdaki görseller nerede saklanır?'),
    a: t(
      'As separate files in ppt/media/, usually stored without recompression. A slide refers to an image through an r:embed ID that its .rels file maps to the media file. On this page, press Open next to an image in the Contents tab to see its own fields.',
      'ppt/media/ içinde ayrı dosyalar olarak; çoğunlukla yeniden sıkıştırılmadan saklanır. Bir slayt görsele, .rels dosyasının medya dosyasına eşlediği bir r:embed kimliğiyle başvurur. Bir görselin kendi alanlarını görmek için bu sayfada İçerik sekmesinde yanındaki Aç düğmesine basın.',
    ),
  },
  {
    q: t('Where are the speaker notes?', 'Konuşmacı notları nerede?'),
    a: t(
      'In ppt/notesSlides/notesSlideN.xml, one per slide that has notes, linked from the slide’s relationships.',
      'Notu olan her slayt için bir tane olmak üzere ppt/notesSlides/notesSlideN.xml içinde; slaydın ilişkilerinden bağlanır.',
    ),
  },
];
