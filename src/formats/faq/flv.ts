import type { T } from '../../core/i18n';
import type { Faq } from './types';

export const faq = (t: T): Faq[] => [
  {
    q: t('How do I recognise an FLV file from its bytes?', 'Bir FLV dosyasını byte’larından nasıl tanırım?'),
    a: t(
      'It starts with 46 4C 56 01: the letters FLV and version 1. The next byte says what is inside (05 for audio and video, 04 for audio only, 01 for video only), and 00 00 00 09 gives the header length.',
      '46 4C 56 01 ile, yani FLV harfleri ve sürüm 1 ile başlar. Sonraki byte içeriği söyler (ses ve video için 05, yalnızca ses için 04, yalnızca video için 01); 00 00 00 09 ise başlığın uzunluğudur.',
    ),
  },
  {
    q: t('How is an FLV file organised?', 'Bir FLV dosyası nasıl düzenlenir?'),
    a: t(
      'After the header the file is a chain of tags. Each has an 11-byte header with a type (8 audio, 9 video, 18 script data), a 24-bit size and a time in milliseconds, then the data, then a 32-bit number that repeats how long the tag was. There is no index: a player that wants to seek reads the tags or uses the keyframe list some tools add to onMetaData.',
      'Başlıktan sonra dosya bir etiket zinciridir. Her etikette tür (8 ses, 9 video, 18 betik verisi), 24 bitlik boyut ve milisaniye olarak zaman taşıyan 11 byte’lık bir başlık, ardından veri, ardından etiketin uzunluğunu yineleyen 32 bitlik bir sayı bulunur. Dizin yoktur: arama yapmak isteyen oynatıcı etiketleri okur ya da bazı araçların onMetaData içine eklediği anahtar kare listesini kullanır.',
    ),
  },
  {
    q: t('Which codecs can an FLV file hold?', 'Bir FLV dosyası hangi codec’leri taşıyabilir?'),
    a: t(
      'The original list has Sorenson H.263, Screen video, On2 VP6 and H.264 for video, and ADPCM, MP3, Nellymoser, Speex, AAC and PCM for audio. Enhanced RTMP added codecs named by a FourCC, among them HEVC, VP9 and AV1 for video and Opus for audio.',
      'Özgün listede video için Sorenson H.263, Screen video, On2 VP6 ve H.264; ses için ADPCM, MP3, Nellymoser, Speex, AAC ve PCM vardır. Enhanced RTMP, FourCC ile adlandırılan codec’ler ekledi: video için HEVC, VP9 ve AV1, ses için Opus bunların arasındadır.',
    ),
  },
  {
    q: t('What is the difference between FLV and SWF?', 'FLV ile SWF arasındaki fark nedir?'),
    a: t(
      'FLV holds only video and sound. SWF is a program with vector graphics, images, sounds and ActionScript code, and needs a Flash player to run. A SWF page often played an FLV file, which is why the two were seen together.',
      'FLV yalnızca video ve ses taşır. SWF ise vektör çizimleri, resimleri, sesleri ve ActionScript kodu olan bir programdır ve çalışmak için Flash oynatıcısı ister. Bir SWF çoğu zaman bir FLV dosyasını oynatırdı; ikisi bu yüzden birlikte görülürdü.',
    ),
  },
  {
    q: t('Can FLV be turned into MP4 without re-encoding?', 'FLV yeniden kodlamadan MP4’e çevrilebilir mi?'),
    a: t(
      'Yes, when it holds H.264 and AAC. The sequence header tags carry the same configuration records as the avcC and esds boxes of an MP4 file, so a tool such as FFmpeg only repacks the frames (-c copy). Files with Sorenson H.263 or VP6 video have to be encoded again.',
      'İçinde H.264 ve AAC varsa evet. Dizi başlığı etiketleri MP4 dosyasının avcC ve esds kutularıyla aynı yapılandırma kayıtlarını taşır; bu yüzden FFmpeg gibi bir araç kareleri yalnızca yeniden paketler (-c copy). Sorenson H.263 ya da VP6 videolu dosyaların yeniden kodlanması gerekir.',
    ),
  },
];
