import type { Builder } from '../core/model';
import { mp4 } from './mp4';
import { tiff } from './tiff';

/** HEIC and the other HEIF images: the box parser, plus the TIFF one for the Exif item. A file of its own, so that MP4, MOV and AVIF do not download the TIFF code. */
export const heic = (b: Uint8Array, B: Builder) => mp4(b, B, tiff);
