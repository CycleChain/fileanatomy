import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a Matroska file from its bytes?', 'Bir Matroska dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with the EBML header ID 1A 45 DF A3. Inside that header the DocType element (ID 42 82) holds "matroska"; WebM files use the same layout with "webm".',
      'EBML başlık kimliği 1A 45 DF A3 ile başlar. Bu başlığın içindeki DocType öğesi (kimlik 42 82) "matroska" taşır; WebM dosyaları aynı yapıyı "webm" ile kullanır.',
    ),
  },
  {
    q: t('How does EBML encode IDs and sizes?', 'EBML kimlikleri ve boyutları nasıl kodlar?'),
    a: t(
      'As variable-length integers. The number of leading zero bits in the first byte, plus one, is the length: 1xxxxxxx is one byte, 01xxxxxx two bytes, up to eight. For sizes the marker bit is dropped; for IDs it is kept, which is why Cluster is written 1F 43 B6 75. A size with all value bits set means unknown.',
      'Değişken uzunluklu tamsayılar olarak. İlk byte’taki baştaki sıfır bit sayısının bir fazlası uzunluktur: 1xxxxxxx bir byte, 01xxxxxx iki byte, sekize kadar. Boyutlarda işaret biti atılır; kimliklerde korunur, bu yüzden Cluster 1F 43 B6 75 olarak yazılır. Tüm değer bitleri 1 olan bir boyut bilinmiyor demektir.',
    ),
  },
  {
    q: t('What is an unknown-size Cluster?', 'Boyutu bilinmeyen Cluster nedir?'),
    a: t(
      'Live recorders and streamers cannot know a cluster’s size in advance, so they write the all-ones size and keep going. A reader ends the cluster when the next top-level element, such as another Cluster or Cues, begins.',
      'Canlı kaydediciler ve yayıncılar bir kümenin boyutunu önceden bilemez; bu yüzden tümü 1 olan boyutu yazıp devam eder. Okuyucu kümeyi bir sonraki üst düzey öğe, örneğin başka bir Cluster ya da Cues başladığında bitirir.',
    ),
  },
  {
    q: t('Where are the frames?', 'Kareler nerede?'),
    a: t(
      'In SimpleBlock or BlockGroup/Block elements inside each Cluster. A block starts with the track number as a variable-length integer, a signed 16-bit timestamp relative to the cluster’s Timestamp, and a flags byte (keyframe, lacing), followed by the codec data.',
      'Her Cluster içindeki SimpleBlock ya da BlockGroup/Block öğelerinde. Bir blok değişken uzunluklu tamsayı olarak iz numarası, kümenin Timestamp değerine göre işaretli 16 bitlik zaman damgası ve bir bayrak byte’ı (anahtar kare, lacing) ile başlar, ardından codec verisi gelir.',
    ),
  },
  {
    q: t('Why does a Matroska file start with SeekHead and Void?', 'Matroska dosyası neden SeekHead ve Void ile başlar?'),
    a: t(
      'SeekHead lists where Info, Tracks, Cues and Tags are, so a player can jump to them. Writers reserve a Void element next to it so they can add Cues or a longer SeekHead after recording without moving the rest of the file.',
      'SeekHead; Info, Tracks, Cues ve Tags öğelerinin nerede olduğunu listeler, böylece oynatıcı onlara atlayabilir. Yazıcılar yanına bir Void öğesi ayırır; kayıttan sonra dosyanın geri kalanını kaydırmadan Cues ya da daha uzun bir SeekHead ekleyebilsinler diye.',
    ),
  },
];
