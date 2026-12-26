import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a PSD file?', 'PSD dosyası nedir?'),
    a: t(
      'The working file of Adobe Photoshop. It keeps every layer with its position, mask, blend mode and name, so the picture can still be edited. Most files also hold one merged image of all visible layers. The first four bytes are 38 42 50 53, the text “8BPS”.',
      'Adobe Photoshop’un çalışma dosyasıdır. Her katmanı konumu, maskesi, karıştırma modu ve adıyla saklar; bu yüzden resim sonradan düzenlenebilir. Çoğu dosyada görünen katmanların birleştirilmiş tek bir görüntüsü de bulunur. İlk dört byte 38 42 50 53, yani “8BPS” metnidir.',
    ),
  },
  {
    q: t('How do I open a PSD file without Photoshop?', 'Photoshop olmadan PSD dosyası nasıl açılır?'),
    a: t(
      'GIMP and Krita open the layers, although some effects and text come out as plain pixels or are left out. Preview on a Mac shows the merged image. On this page you see the layer names, channels, masks and metadata of the file, but not the picture. The file stays on your computer.',
      'GIMP ve Krita katmanları açar; ancak bazı efektler ve metinler düz piksel olarak gelir ya da hiç gelmez. Mac’teki Önizleme birleşik görüntüyü gösterir. Bu sayfada dosyanın katman adlarını, kanallarını, maskelerini ve meta verisini görürsünüz, resmin kendisini değil. Dosya bilgisayarınızda kalır.',
    ),
  },
  {
    q: t('What is the difference between PSD and PSB?', 'PSD ile PSB arasındaki fark nedir?'),
    a: t(
      'PSB is the Large Document Format. A PSD may be 30,000 pixels wide or high and 2 GB in size; a PSB may be 300,000 pixels wide or high. In the bytes, the version is 2 instead of 1, the lengths of the layer section and of each channel take 8 bytes instead of 4, and the sizes of compressed rows take 4 bytes instead of 2.',
      'PSB büyük belge biçimidir. PSD’nin eni ve boyu en çok 30.000 piksel, boyutu en çok 2 GB olabilir; PSB’nin eni ve boyu 300.000 piksele çıkabilir. Byte’lara bakıldığında sürüm 1 yerine 2’dir, katman bölümünün ve her kanalın uzunluğu 4 yerine 8 byte, sıkıştırılmış satırların boyutları 2 yerine 4 byte tutar.',
    ),
  },
  {
    q: t('Why does my PSD look white or empty in another program?', 'PSD dosyam başka bir programda neden beyaz ya da boş görünüyor?'),
    a: t(
      'Many viewers read only the merged image at the end of the file. When a file is saved with “Maximize Compatibility” off, that image is not the real picture. The byte “Real merged image” in resource 1057 is then 0. Save the file again in Photoshop with the option on; you find it under Preferences, File Handling.',
      'Birçok görüntüleyici yalnızca dosyanın sonundaki birleşik görüntüyü okur. Dosya “Uyumluluğu En Üst Düzeye Çıkar” kapalıyken kaydedildiyse bu görüntü gerçek resim değildir. O zaman 1057 numaralı kaynaktaki “Gerçek birleşik görüntü” byte’ı 0 olur. Dosyayı Photoshop’ta bu seçenek açıkken yeniden kaydedin; seçenek Tercihler’de, Dosya İşleme bölümündedir.',
    ),
  },
  {
    q: t('Can I recover layers from a damaged PSD?', 'Bozuk bir PSD dosyasından katmanlar kurtarılabilir mi?'),
    a: t(
      'Sometimes. Each layer states the length of its pixels, so the layers before the damage can still be read. When only the end of the file is missing, the layers are often whole and the merged image is lost. Open the file here: the report names the first place where the lengths stop fitting. Work on a copy.',
      'Bazen. Her katman piksellerinin uzunluğunu yazar; bu yüzden hasardan önceki katmanlar yine okunabilir. Yalnızca dosyanın sonu eksikse çoğu zaman katmanlar sağlamdır, birleşik görüntü kaybolmuştur. Dosyayı burada açın: rapor, uzunlukların tutmadığı ilk yeri söyler. Bir kopya üzerinde çalışın.',
    ),
  },
  {
    q: t('Why are PSD files so large?', 'PSD dosyaları neden bu kadar büyük?'),
    a: t(
      'Every layer stores its own pixels, and the merged image stores them once more. The usual compression, PackBits, only shortens runs of equal bytes, so photos hardly shrink. Smart objects add whole files inside the PSD. Cropping layers to their content and leaving out hidden ones helps most.',
      'Her katman kendi piksellerini saklar, birleşik görüntü ise hepsini bir kez daha saklar. Sık kullanılan sıkıştırma olan PackBits yalnızca yinelenen byte’ları kısaltır; fotoğraflar bu yüzden pek küçülmez. Akıllı nesneler PSD’nin içine bütün dosyalar ekler. En çok işe yarayan, katmanları içeriklerine kırpmak ve gizli katmanları çıkarmaktır.',
    ),
  },
  {
    q: t('Does a PSD file contain personal data?', 'PSD dosyasında kişisel veri bulunur mu?'),
    a: t(
      'It can. The XMP resource (1060) holds dates, the program and often an edit history, IPTC (1028) the author and caption, and Exif (1058) camera data. Hidden layers and layer names stay in the file too. Look at the image resources here before you send a PSD to someone, or send a PNG or JPEG instead.',
      'Bulunabilir. XMP kaynağı (1060) tarihleri, programı ve çoğu zaman düzenleme geçmişini, IPTC (1028) yazarı ve açıklamayı, Exif (1058) kamera bilgilerini tutar. Gizli katmanlar ve katman adları da dosyada kalır. Bir PSD göndermeden önce görüntü kaynaklarına burada bakın ya da yerine PNG veya JPEG gönderin.',
    ),
  },
  {
    q: t('What does 8BIM mean?', '8BIM ne demektir?'),
    a: t(
      'It is the four-byte mark in front of each block that Photoshop writes: image resources, blend modes and the extra data of layers. The same blocks also occur in JPEG and TIFF files that Photoshop saved, so 8BIM alone does not mean that a file is a PSD. A PSD starts with 8BPS.',
      'Photoshop’un yazdığı her bloğun önündeki dört byte’lık işarettir: görüntü kaynaklarında, karıştırma modlarında ve katmanların ek verisinde bulunur. Aynı bloklar Photoshop’un kaydettiği JPEG ve TIFF dosyalarında da geçer; bu yüzden tek başına 8BIM, dosyanın PSD olduğunu göstermez. PSD dosyası 8BPS ile başlar.',
    ),
  },
];
