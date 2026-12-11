import type { T } from '../../core/i18n';
import type { Faq } from './types';
import { faq as bmp } from './bmp';
import { faq as cls } from './class';
import { faq as elf } from './elf';
import { faq as flac } from './flac';
import { faq as gif } from './gif';
import { faq as gzip } from './gzip';
import { faq as ico } from './ico';
import { faq as jpeg } from './jpeg';
import { faq as macho } from './macho';
import { faq as mp3 } from './mp3';
import { faq as mp4 } from './mp4';
import { faq as ogg } from './ogg';
import { faq as pdf } from './pdf';
import { faq as pe } from './pe';
import { faq as png } from './png';
import { faq as sqlite } from './sqlite';
import { faq as tar } from './tar';
import { faq as wasm } from './wasm';
import { faq as wav } from './wav';
import { faq as webp } from './webp';
import { faq as x509 } from './x509';
import { faq as zip } from './zip';
import { faq as deb } from './deb';
import { faq as svg } from './svg';
import { faq as tga } from './tga';
import { faq as dds } from './dds';
import { faq as aac } from './aac';
import { faq as avi } from './avi';
import { faq as mkv } from './mkv';
import { faq as webm } from './webm';
import { faq as avif } from './avif';
import { faq as mov } from './mov';
import { faq as sevenzip } from './sevenzip';
import { faq as rar } from './rar';
import { faq as iso } from './iso';
import { faq as docx } from './docx';
import { faq as xlsx } from './xlsx';
import { faq as pptx } from './pptx';
import { faq as apk } from './apk';
import { faq as dmg } from './dmg';
import { faq as msi } from './msi';
import { faq as obj } from './obj';
import { faq as gltf } from './gltf';
import { faq as fbx } from './fbx';
import { faq as blend } from './blend';
import { faq as max3ds } from './max3ds';
import { faq as gr2 } from './gr2';
import { faq as dicom } from './dicom';
import { faq as tiff } from './tiff';
import { faq as gbr } from './gbr';
import { faq as icc } from './icc';
import { faq as nitf } from './nitf';
import { faq as pcx } from './pcx';
import { faq as dcx } from './dcx';
import { faq as pif } from './pif';
import { faq as tim } from './tim';
import { faq as wmf } from './wmf';
import { faq as xwd } from './xwd';

export type { Faq };

const ALL: Record<string, (t: T) => Faq[]> = {
  bmp, class: cls, elf, flac, gif, gzip, ico, jpeg, macho, mp3, mp4, ogg, pdf, pe, png, sqlite, tar, wasm, wav, webp, x509, zip, deb, svg, tga, dds, aac, avi, mkv, webm, avif, mov, sevenzip, rar, iso, docx, xlsx, pptx, apk, dmg, msi, obj, gltf, fbx, blend, max3ds, gr2, dicom, tiff, gbr, icc, nitf, pcx, dcx, pif, tim, wmf, xwd,
};

/** The FAQ of a format in the translator's language; empty when it has none. */
export const faqFor = (key: string, t: T): Faq[] => ALL[key]?.(t) ?? [];
