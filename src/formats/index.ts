import { builder } from '../core/model';
import type { Builder, Model } from '../core/model';
import { elf } from './elf';
import { png } from './png';
import { zip } from './zip';

type Parser = (b: Uint8Array, B: Builder) => void;

const PARSERS: [string, string[], Parser][] = [
  ['PNG', ['\x89PNG'], png],
  ['ZIP', ['PK\x03\x04', 'PK\x05\x06'], zip],
  ['ELF', ['\x7fELF'], elf],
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

export function detect(b: Uint8Array): [string, Parser | null] {
  const head = String.fromCharCode(...b.subarray(0, 16));
  for (const [fmt, magics, fn] of PARSERS) if (magics.some((m) => head.startsWith(m))) return [fmt, fn];
  const guess = GUESSES.find(([m]) => head.startsWith(m));
  return [guess ? guess[1] : 'Tanınmadı', null];
}

/** Never throws: a parser that fails midway keeps the fields it found and reports why. */
export function parse(b: Uint8Array): Model {
  const [fmt, fn] = detect(b);
  const B = builder();
  let err = '';
  if (!fn) err = 'Bu format için henüz ayrıştırıcı yok; byte’lar ham gösteriliyor.';
  else {
    try {
      fn(b, B);
    } catch (e) {
      err = 'Ayrıştırma yarıda kaldı: ' + (e instanceof Error ? e.message : String(e));
    }
  }
  return { fmt, err, ...B.done(b) };
}
