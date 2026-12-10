import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How is WebM different from Matroska?', 'WebM, Matroska’dan nasıl farklıdır?'),
    a: t(
      'WebM is a subset of Matroska: the same EBML element tree, with DocType "webm" and only royalty-free codecs, VP8, VP9 or AV1 for video and Vorbis or Opus for audio. Browsers play WebM; general Matroska files with other codecs may not play.',
      'WebM, Matroska’nın bir alt kümesidir: aynı EBML öğe ağacı, DocType "webm" ve yalnızca telifsiz codec’ler; video için VP8, VP9 ya da AV1, ses için Vorbis ya da Opus. Tarayıcılar WebM oynatır; başka codec’ler kullanan genel Matroska dosyalarını oynatmayabilir.',
    ),
  },
  {
    q: t('How do I recognise a WebM file from its bytes?', 'Bir WebM dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with 1A 45 DF A3, the EBML header ID, and the DocType element inside it (42 82, then a size byte, then the text) reads "webm".',
      'EBML başlık kimliği olan 1A 45 DF A3 ile başlar ve içindeki DocType öğesi (42 82, ardından bir boyut byte’ı, sonra metin) "webm" okunur.',
    ),
  },
  {
    q: t('Where is the Opus or Vorbis setup?', 'Opus ya da Vorbis kurulumu nerede?'),
    a: t(
      'In the audio TrackEntry’s CodecPrivate element. For Opus it is the 19-byte OpusHead (channels, pre-skip, sample rate); for Vorbis it is the three Vorbis headers packed with Xiph lacing.',
      'Ses TrackEntry’sinin CodecPrivate öğesinde. Opus için 19 byte’lık OpusHead’dir (kanallar, ön atlama, örnekleme hızı); Vorbis için Xiph lacing ile paketlenmiş üç Vorbis başlığıdır.',
    ),
  },
  {
    q: t('Why can a WebM file be streamed while it is still being written?', 'WebM dosyası neden yazılırken yayınlanabilir?'),
    a: t(
      'Segment and Cluster sizes can be written as unknown, and each cluster carries its own timestamp. A player can start at any cluster that begins with a keyframe, which is how MediaRecorder and live WebM streams work.',
      'Segment ve Cluster boyutları bilinmiyor olarak yazılabilir ve her küme kendi zaman damgasını taşır. Oynatıcı anahtar kareyle başlayan herhangi bir kümeden başlayabilir; MediaRecorder ve canlı WebM yayınları böyle çalışır.',
    ),
  },
];
