import { at, by } from '../core/bytes';
import type { Builder } from '../core/model';

/** Bytes taken by the ID3v2 tag (version 2.2 to 2.4) that starts at o, or 0. */
export function id3Size(b: Uint8Array, o = 0) {
  if (o + 10 > b.length || !at(b, o, 'ID3') || b[o + 3]! < 2 || b[o + 3]! > 4 || (b[o + 6]! | b[o + 7]! | b[o + 8]! | b[o + 9]!) & 0x80) return 0;
  return 10 + ((b[o + 6]! << 21) | (b[o + 7]! << 14) | (b[o + 8]! << 7) | b[o + 9]!) + (b[o + 5]! & 0x10 ? 10 : 0);
}

/** Where the ID3v2 tags at the start of the file end; it can lie past the end of the file. */
export function id3End(b: Uint8Array) {
  let p = 0;
  for (let n = id3Size(b); n; n = id3Size(b, p)) p += n;
  return p;
}

/** Maps the ID3v2 tag at o as its header and one field of frames; returns where it ends. */
export function id3Tag(b: Uint8Array, B: Builder, o: number, why: string) {
  const { t } = B;
  const end = Math.min(o + id3Size(b, o), b.length);
  B.group(t('ID3v2 tag', 'ID3v2 etiketi'));
  B.add(o, 10, 'hdr', t('ID3v2 header', 'ID3v2 başlığı'), `ID3v2.${b[o + 3]}.${b[o + 4]}`, why);
  if (end > o + 10) B.add(o + 10, end - o - 10, 'dat', t('ID3v2 frames', 'ID3v2 çerçeveleri'), by(end - o - 10));
  if (o + id3Size(b, o) > b.length) B.short(b.length);
  return end;
}
