import { translator } from '../core/i18n';
import type { Lang, T } from '../core/i18n';
import { builder } from '../core/model';
import type { Builder, Model } from '../core/model';
import { elf } from './elf';
import { png } from './png';
import { zip } from './zip';

export type CategoryKey = 'images' | 'archives' | 'executables';

export interface Category {
  key: CategoryKey;
  name: (t: T) => string;
  summary: (t: T) => string;
}

export const CATEGORIES: Category[] = [
  { key: 'images', name: (t) => t('Images', 'Görseller'), summary: (t) => t('Raster and vector image formats: headers, palettes, compressed pixel data.', 'Raster ve vektör görsel formatları: başlıklar, paletler, sıkıştırılmış piksel verisi.') },
  { key: 'archives', name: (t) => t('Archives', 'Arşivler'), summary: (t) => t('Containers that pack and compress files: entries, directories, checksums.', 'Dosyaları paketleyip sıkıştıran kapsayıcılar: kayıtlar, dizinler, sağlamalar.') },
  { key: 'executables', name: (t) => t('Executables', 'Çalıştırılabilirler'), summary: (t) => t('Programs and libraries: headers, segments, sections the loader maps into memory.', 'Programlar ve kütüphaneler: yükleyicinin belleğe eşlediği başlıklar, segmentler, bölümler.') },
];

type Parser = (b: Uint8Array, B: Builder) => void;

export interface Format {
  key: string;
  name: string;
  category: CategoryKey;
  magics: string[];
  parser: Parser;
  sample: string;
  summary: (t: T) => string;
  sampleNote: (t: T) => string;
}

export const FORMATS: Format[] = [
  {
    key: 'png', name: 'PNG', category: 'images', magics: ['\x89PNG'], parser: png, sample: 'sample.png',
    summary: (t) => t('Lossless image made of chunks, each with a length, a type and a CRC-32.', 'Bloklardan oluşan kayıpsız görsel; her blokta uzunluk, tür ve CRC-32 var.'),
    sampleNote: (t) => t('Sample: 4×4 RGB image with a tEXt comment (made for this project).', 'Örnek: 4×4 RGB görüntü, tEXt yorumu ile (bu proje için üretildi).'),
  },
  {
    key: 'zip', name: 'ZIP', category: 'archives', magics: ['PK\x03\x04', 'PK\x05\x06'], parser: zip, sample: 'sample.zip',
    summary: (t) => t('Archive with a local header before each file and a central directory at the end.', 'Her dosyadan önce yerel başlık, sonda merkezi dizin bulunan arşiv.'),
    sampleNote: (t) => t('Sample: two files, one stored and one deflated (made for this project).', 'Örnek: biri sıkıştırmasız, biri deflate iki dosya (bu proje için üretildi).'),
  },
  {
    key: 'elf', name: 'ELF', category: 'executables', magics: ['\x7fELF'], parser: elf, sample: 'exit42.elf',
    summary: (t) => t('Executable and object format of Linux and most Unix systems.', 'Linux ve çoğu Unix sisteminin çalıştırılabilir ve nesne dosyası formatı.'),
    sampleNote: (t) => t('Sample: a tiny x86-64 program that calls exit(42) (made for this project).', 'Örnek: x86-64’te exit(42) çağıran küçük program (bu proje için üretildi).'),
  },
];

/** Formats recognised by magic bytes but not parsed yet. */
const GUESSES: [string, string][] = [
  ['%PDF', 'PDF'],
  ['GIF8', 'GIF'],
  ['\xff\xd8\xff', 'JPEG'],
  ['MZ', 'Windows PE/EXE'],
  ['RIFF', 'RIFF (WAV, AVI, WebP)'],
  ['\x1f\x8b', 'gzip'],
  ['7z\xbc\xaf', '7-Zip'],
  ['ID3', 'MP3'],
  ['\0asm', 'WebAssembly'],
  ['\xca\xfe\xba\xbe', 'Java class / Mach-O fat'],
  ['\xcf\xfa\xed\xfe', 'Mach-O 64-bit'],
  ['SQLite format 3', 'SQLite'],
];

export function detect(b: Uint8Array): { name: string; format: Format | null } {
  const head = String.fromCharCode(...b.subarray(0, 16));
  const format = FORMATS.find((f) => f.magics.some((m) => head.startsWith(m)));
  if (format) return { name: format.name, format };
  return { name: GUESSES.find(([m]) => head.startsWith(m))?.[1] ?? '?', format: null };
}

/** Never throws: a parser that fails midway keeps the fields it found and reports why. */
export function parse(b: Uint8Array, lang: Lang = 'en'): Model {
  const t = translator(lang);
  const { name, format } = detect(b);
  const B = builder(t);
  let err = '';
  if (!format) err = t('No parser for this format yet; bytes are shown raw.', 'Bu format için henüz ayrıştırıcı yok; byte’lar ham gösteriliyor.');
  else {
    try {
      format.parser(b, B);
    } catch (e) {
      err = t('Parsing stopped early: ', 'Ayrıştırma yarıda kaldı: ') + (e instanceof Error ? e.message : String(e));
    }
  }
  return { fmt: name === '?' ? t('Unknown', 'Tanınmadı') : name, err, ...B.done(b) };
}
