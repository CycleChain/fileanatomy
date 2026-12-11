// Reads samples/<key>/presets.json at build time; a missing manifest means no preset tabs.
import { presetsOf } from '../core/presets';
import type { Preset } from '../core/presets';

export async function loadPresets(key: string, dir = 'samples'): Promise<Preset[]> {
  const file = Bun.file(`${dir}/${key}/presets.json`);
  if (!(await file.exists())) return [];
  const list = presetsOf(await file.json(), key);
  for (const p of list) if (!(await Bun.file(`${dir}/${key}/${p.file}`).exists())) throw new Error(`${key}/presets.json: ${p.file} is missing`);
  return list;
}
