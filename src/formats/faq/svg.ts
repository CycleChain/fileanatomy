import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an SVG file from its bytes?', 'Bir SVG dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'SVG is text, so there is no binary magic number. After an optional byte order mark, XML declaration, comments and DOCTYPE, the first element is <svg>, usually with xmlns="http://www.w3.org/2000/svg". Files that start with 1F 8B are gzip-compressed SVG (.svgz).',
      'SVG metin olduğu için binary bir sihirli sayısı yoktur. İsteğe bağlı bayt sırası işareti, XML bildirimi, yorumlar ve DOCTYPE’tan sonra ilk öğe <svg>’dir ve genellikle xmlns="http://www.w3.org/2000/svg" taşır. 1F 8B ile başlayan dosyalar gzip ile sıkıştırılmış SVG’dir (.svgz).',
    ),
  },
  {
    q: t('What do width, height and viewBox do?', 'width, height ve viewBox ne işe yarar?'),
    a: t(
      'width and height set the size the drawing takes on the page. viewBox gives four numbers, min-x, min-y, width and height, for the coordinate system the shapes use, which is scaled to fit that size. With a viewBox and no width or height the drawing scales to its container.',
      'width ve height çizimin sayfada kaplayacağı boyutu belirler. viewBox, şekillerin kullandığı koordinat sistemi için dört sayı verir: min-x, min-y, genişlik ve yükseklik; bu sistem o boyuta sığacak şekilde ölçeklenir. viewBox olup width ya da height olmadığında çizim kapsayıcısına göre ölçeklenir.',
    ),
  },
  {
    q: t('Is an SVG file safe to open?', 'Bir SVG dosyasını açmak güvenli mi?'),
    a: t(
      'As an image through <img> or CSS, browsers run no scripts and load no external resources from it. Opened directly or inlined into a page, an SVG can run <script> elements and event handler attributes, which is why sites that accept uploads sanitise SVG or serve it from another origin.',
      '<img> ya da CSS ile görsel olarak kullanıldığında tarayıcılar içindeki betikleri çalıştırmaz ve dış kaynak yüklemez. Doğrudan açıldığında ya da sayfaya gömüldüğünde SVG, <script> öğelerini ve olay işleyici özniteliklerini çalıştırabilir; yükleme kabul eden siteler bu yüzden SVG’yi temizler ya da başka bir kökenden sunar.',
    ),
  },
  {
    q: t('Why does the map show whitespace fields?', 'Harita neden boşluk alanları gösteriyor?'),
    a: t(
      'The line breaks and indentation between tags are part of the file and count as bytes, although nothing draws them. Minifiers remove them, which is often the biggest saving on hand-written SVG.',
      'Etiketler arasındaki satır sonları ve girinti, hiçbir şey çizmeseler de dosyanın parçasıdır ve byte olarak sayılır. Küçültücüler bunları kaldırır; elle yazılmış SVG’de en büyük kazanç çoğu zaman budur.',
    ),
  },
  {
    q: t('What is the DOCTYPE in older SVG files?', 'Eski SVG dosyalarındaki DOCTYPE nedir?'),
    a: t(
      'SVG 1.0 and 1.1 files often reference the SVG DTD. SVG 2 removed it, browsers never fetch it, and a DOCTYPE can declare entities, so many tools strip it.',
      'SVG 1.0 ve 1.1 dosyaları genellikle SVG DTD’sine başvurur. SVG 2 bunu kaldırdı, tarayıcılar onu hiç indirmez ve bir DOCTYPE varlık (entity) tanımlayabildiği için birçok araç onu siler.',
    ),
  },
];
