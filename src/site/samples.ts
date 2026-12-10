/** Sample files shown on the static pages; `path` is where each page lives in dist/. */
export interface Sample {
  key: string;
  label: string;
  path: string;
  file: string;
  note: string;
}

export const SAMPLES: Sample[] = [
  { key: 'png', label: 'PNG', path: '', file: 'sample.png', note: 'Örnek: 4×4 RGB görüntü, tEXt yorumu ile (bu proje için üretildi).' },
  { key: 'zip', label: 'ZIP', path: 'zip/', file: 'sample.zip', note: 'Örnek: biri sıkıştırmasız, biri deflate iki dosya (bu proje için üretildi).' },
  { key: 'elf', label: 'ELF', path: 'elf/', file: 'exit42.elf', note: 'Örnek: x86-64’te exit(42) çağıran küçük program (bu proje için üretildi).' },
];
