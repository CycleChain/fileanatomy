import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise a QuickTime .mov file from its bytes?', 'Bir QuickTime .mov dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'Modern files start with an ftyp atom whose major brand at offset 8 is "qt  " (q, t and two spaces). Older files have no ftyp and start straight with a moov, mdat, wide, free or pnot atom.',
      'Modern dosyalar 8. konumdaki ana markası "qt  " (q, t ve iki boşluk) olan bir ftyp atomuyla başlar. Eski dosyalarda ftyp yoktur ve doğrudan bir moov, mdat, wide, free ya da pnot atomuyla başlar.',
    ),
  },
  {
    q: t('How is MOV related to MP4?', 'MOV ile MP4 arasındaki ilişki nedir?'),
    a: t(
      'MP4 was standardised from the QuickTime format, so both are trees of size-and-type boxes (QuickTime calls them atoms) with moov, trak and sample tables. MOV allows things MP4 does not, such as QuickTime-only codecs, sound description versions 1 and 2, and meta without version and flags.',
      'MP4, QuickTime formatından standartlaştırıldı; bu yüzden ikisi de moov, trak ve örnek tabloları olan boyut-tür kutularından (QuickTime bunlara atom der) oluşan ağaçlardır. MOV, MP4’ün izin vermediği şeylere izin verir: yalnızca QuickTime’a özgü codec’ler, ses tanımı sürüm 1 ve 2, sürüm ve bayrak içermeyen meta gibi.',
    ),
  },
  {
    q: t('What is the wide atom?', 'wide atomu nedir?'),
    a: t(
      'An 8-byte placeholder right before mdat. If mdat grows past 4 GB while recording, the writer turns the wide atom into the start of mdat with a 64-bit size, without moving any data.',
      'mdat’tan hemen önce duran 8 byte’lık yer tutucu. Kayıt sırasında mdat 4 GB’ı aşarsa yazıcı wide atomunu 64 bit boyutlu mdat’ın başlangıcına dönüştürür; hiçbir veriyi kaydırmaz.',
    ),
  },
  {
    q: t('Why does moov come at the end of some .mov files?', 'Bazı .mov dosyalarında moov neden sonda?'),
    a: t(
      'A camera or recorder only knows the sample tables after recording ends, so it writes mdat first and moov last. Such files cannot start playing over the network until moov is fetched; tools like ffmpeg -movflags faststart move moov to the front.',
      'Kamera ya da kaydedici örnek tablolarını ancak kayıt bitince bilir; bu yüzden önce mdat’ı, en son moov’u yazar. Bu dosyalar moov indirilene kadar ağ üzerinden oynatılmaya başlayamaz; ffmpeg -movflags faststart gibi araçlar moov’u öne taşır.',
    ),
  },
];
