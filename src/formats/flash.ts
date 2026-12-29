// What an FLV audio or video tag and the sound and video tags of a SWF movie share: the codec numbers and the sound byte.
import type { T } from '../core/i18n';
import type { Bit } from '../core/model';

/** SoundFormat: 0 to 15, as FLV and SWF number them. */
export const SOUND = (t: T): Record<number, string> => ({
  0: t('PCM, byte order of the writer', 'PCM, yazan makinenin byte sırasıyla'),
  1: 'ADPCM',
  2: 'MP3',
  3: 'PCM, little-endian',
  4: 'Nellymoser 16 kHz mono',
  5: 'Nellymoser 8 kHz mono',
  6: 'Nellymoser',
  7: 'G.711 A-law',
  8: 'G.711 mu-law',
  9: t('named by a FourCC (Enhanced RTMP)', 'FourCC ile adlandırılır (Enhanced RTMP)'),
  10: 'AAC',
  11: 'Speex 16 kHz mono',
  14: 'MP3 8 kHz',
  15: t('device-specific', 'cihaza özgü'),
});

/** CodecID of a video tag or stream. */
export const VIDEO = (t: T): Record<number, string> => ({
  2: 'Sorenson H.263',
  3: t('Screen video', 'Ekran videosu (Screen video)'),
  4: 'On2 VP6',
  5: t('On2 VP6 with alpha', 'alfa kanallı On2 VP6'),
  6: t('Screen video 2', 'Ekran videosu 2 (Screen video 2)'),
  7: 'H.264 (AVC)',
});

export const RATE = (t: T): Record<number, string> => ({ 0: t('5.5 kHz', '5,5 kHz'), 1: '11 kHz', 2: '22 kHz', 3: '44 kHz' });

/** The bits of the byte that opens a sound: format, rate, sample size, channels. */
export const soundBits = (t: T): Bit[] => [
  { at: 4, w: 4, name: t('Sound format', 'Ses biçimi'), vals: SOUND(t) },
  { at: 2, w: 2, name: t('Sample rate', 'Örnekleme hızı'), vals: RATE(t) },
  { at: 1, name: t('16-bit samples', '16 bitlik örnekler') },
  { at: 0, name: t('Stereo', 'Stereo') },
];

/** Formats whose rate and channels are part of the format: players ignore the bits for them. */
export const FIXED = [4, 5, 11];

export const soundName = (t: T, x: number) => {
  const f = x >> 4;
  if (FIXED.includes(f)) return SOUND(t)[f]!;
  return `${SOUND(t)[f] ?? t(`format ${f}`, `biçim ${f}`)}, ${RATE(t)[(x >> 2) & 3]}, ${x & 2 ? 16 : 8} bit, ${x & 1 ? 'stereo' : 'mono'}`;
};
