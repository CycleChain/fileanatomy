import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('What is a .gr2 file?', '.gr2 dosyası nedir?'),
    a: t(
      'A Granny 3D file, from RAD Game Tools’ animation SDK. Games such as Divinity: Original Sin, Baldur’s Gate 3, Dota 2 and Civilization use it for models, skeletons and animations.',
      'RAD Game Tools’un animasyon SDK’sından bir Granny 3D dosyası. Divinity: Original Sin, Baldur’s Gate 3, Dota 2 ve Civilization gibi oyunlar onu modeller, iskeletler ve animasyonlar için kullanır.',
    ),
  },
  {
    q: t('How do I recognise a Granny file from its bytes?', 'Bir Granny dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'By its first 16 bytes, one of nine fixed signatures. Each one also says the byte order and pointer size the file was written for, for example 29 DE 6C C0 for little-endian 32-bit.',
      'İlk 16 byte’ından: dokuz sabit imzadan biri. Her biri dosyanın yazıldığı bayt sırasını ve işaretçi boyutunu da söyler; örneğin little-endian 32 bit için 29 DE 6C C0.',
    ),
  },
  {
    q: t('How does Granny store pointers on disk?', 'Granny işaretçileri diskte nasıl saklar?'),
    a: t(
      'Sections hold objects laid out as in memory, with pointer slots left empty. Each section’s relocation table lists those slots and the section and offset each must point to; the loader patches them after reading.',
      'Bölümler bellekteki gibi yerleştirilmiş nesneleri, işaretçi yuvaları boş bırakılmış olarak tutar. Her bölümün yer değiştirme tablosu bu yuvaları ve her birinin göstermesi gereken bölümü ve konumu listeler; yükleyici okuduktan sonra bunları doldurur.',
    ),
  },
  {
    q: t('Why can’t the section data be read here?', 'Bölüm verisi burada neden okunamıyor?'),
    a: t(
      'Most game files compress their sections with Oodle or BitKnit, which are proprietary. Even uncompressed data only makes sense with its type descriptors, which the file stores alongside the objects.',
      'Çoğu oyun dosyası bölümlerini tescilli olan Oodle ya da BitKnit ile sıkıştırır. Sıkıştırılmamış veri bile ancak dosyanın nesnelerin yanında sakladığı tür tanımlayıcılarıyla anlam kazanır.',
    ),
  },
];
