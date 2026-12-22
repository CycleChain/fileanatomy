import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { loadPresets } from '../../src/site/presets';
import { expectCoverage, load } from '../helpers';

const KEYS = ['apk', 'elf', 'wasm', 'class', 'pe', 'macho', 'deb', 'dmg', 'msi', 'sqlite'];
const fmt = (key: string) => FORMATS.find((f) => f.key === key)!;
const check = (m: Model, b: Uint8Array) => diagnose(m, b, translator('en'));
/** The value of the part `name` of the n-th flags field called `field`, read from the file in the field's byte order. */
const part = (b: Uint8Array, m: Model, field: string, name: string, n = 0) => {
  const f = m.fields.filter((x) => x.name === field && x.bits)[n];
  const p = f?.bits?.find((x) => x.name === name);
  if (!f || !p) throw new Error(`no bit ${name} in ${field} #${n}`);
  let v = 0n;
  for (let i = 0; i < f.n; i++) v |= BigInt(b[f.o + i]!) << BigInt(8 * (f.le === false ? f.n - 1 - i : i));
  return Number((v >> BigInt(p.at)) & ((1n << BigInt(p.w ?? 1)) - 1n));
};

describe('exec family presets', () => {
  for (const key of KEYS)
    test(`${key}: every preset parses whole, with no gaps and a healthy diagnosis`, async () => {
      const list = await loadPresets(key);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[0]!.file).toBe(fmt(key).sample.split('/').slice(1).join('/'));
      for (const p of list) {
        const b = await load(`${key}/${p.file}`);
        const m = parse(b, 'en');
        expect(m.fmt).toBe(fmt(key).name);
        expect(m.err).toBe('');
        expectCoverage(m, b.length);
        expect(m.fields.some((f) => f.bad)).toBe(false);
        // ELF leaves the zero bytes that align a section unmapped, as in the sample
        for (const g of m.fields.filter((f) => f.k === 'gap')) {
          expect(key).toBe('elf');
          expect(b.subarray(g.o, g.o + g.n).every((x) => x === 0)).toBe(true);
        }
        expect(check(m, b).findings.filter((x) => x.level !== 'info')).toEqual([]);
        expect(b.length).toBeLessThan(64 * 1024);
      }
    });
});

describe('exec family bit fields', () => {
  const open = async (path: string) => {
    const b = await load(path);
    return [b, parse(b, 'en')] as const;
  };
  test('ELF: segment and section flags', async () => {
    const [b, m] = await open('elf/exit42.elf');
    expect(part(b, m, 'p_flags', 'PF_X')).toBe(1);
    expect(part(b, m, 'p_flags', 'PF_W')).toBe(0);
    expect(part(b, m, 'sh_flags', 'SHF_EXECINSTR', 1)).toBe(1);
    // big-endian 32-bit object: the flags are read in file byte order
    const [c, n] = await open('elf/presets/arm-be.o');
    expect(n.fields.find((f) => f.name === 'sh_flags' && f.val === 'AX')?.le).toBe(false);
    expect(part(c, n, 'sh_flags', 'SHF_ALLOC', 2)).toBe(1);
  });
  test('PE: file, DLL and section characteristics', async () => {
    const [b, m] = await open('pe/presets/lib.dll');
    expect(part(b, m, 'Characteristics', 'DLL')).toBe(1);
    expect(part(b, m, 'DllCharacteristics', 'DYNAMIC_BASE')).toBe(1);
    expect(part(b, m, 'Characteristics', 'MEM_EXECUTE', 1)).toBe(1);
    const [c, n] = await open('pe/presets/fixed-gui.exe');
    expect(part(c, n, 'Characteristics', 'RELOCS_STRIPPED')).toBe(1);
    expect(part(c, n, 'DllCharacteristics', 'NX_COMPAT')).toBe(0);
  });
  test('Mach-O: header, protection, section type and code signature flags', async () => {
    const [b, m] = await open('macho/hello.macho');
    expect(part(b, m, 'flags', 'MH_PIE')).toBe(1);
    expect(part(b, m, 'maxprot', 'VM_PROT_EXECUTE', 1)).toBe(1);
    expect(part(b, m, 'flags', 'CS_LINKER_SIGNED', m.fields.filter((f) => f.name === 'flags' && f.bits).length - 1)).toBe(1);
    const [c, n] = await open('macho/presets/object.o');
    expect(part(c, n, 'flags', 'MH_SUBSECTIONS_VIA_SYMBOLS')).toBe(1);
    expect(part(c, n, 'flags', 'S_ATTR_PURE_INSTRUCTIONS', 2)).toBe(1);
  });
  test('WebAssembly: memory limit flags', async () => {
    const [b, m] = await open('wasm/presets/shared-memory.wasm');
    expect(part(b, m, 'Limit flags', 'Shared')).toBe(1);
    const [c, n] = await open('wasm/presets/memory64.wasm');
    expect(part(c, n, 'Limit flags', '64-bit index')).toBe(1);
  });
  test('Java class: access flags', async () => {
    const [b, m] = await open('class/presets/Color.class');
    expect(part(b, m, 'access_flags', 'ACC_ENUM')).toBe(1);
    const [c, n] = await open('class/presets/Counter.class');
    expect(part(c, n, 'access_flags', 'ACC_VOLATILE', 1)).toBe(1);
    expect(part(c, n, 'access_flags', 'ACC_NATIVE', 5)).toBe(1);
  });
  test('deb, DMG and SQLite flags', async () => {
    const [b, m] = await open('deb/sample.deb');
    expect(part(b, m, 'gzip flags', 'FNAME')).toBe(0);
    const [c, n] = await open('dmg/sample.dmg');
    expect(part(c, n, 'Flags', 'Flattened')).toBe(1);
    const [d, o] = await open('sqlite/presets/overflow.sqlite');
    const types = o.fields.filter((f) => f.name === 'Page type');
    expect(types.map((f) => d[f.o])).toEqual([13, 13, 10]);
    expect(part(d, o, 'Page type', 'PTF_ZERODATA', 2)).toBe(1);
    expect(part(d, o, 'Page type', 'PTF_LEAF', 2)).toBe(1);
  });
});

describe('exec family truncation', () => {
  // DMG keeps its trailer at the end, so a cut image is not recognised; APK and PE were already reported
  for (const key of ['elf', 'wasm', 'class', 'macho', 'deb', 'msi', 'sqlite'])
    test(`${key}: the sample cut at up to 90% is broken, the whole sample is healthy`, async () => {
      const b = await load(fmt(key).sample);
      expect(check(parse(b, 'en'), b).status).toBe('healthy');
      // MSI: a 30% cut loses the directory sector needed to recognise it, a 90% cut loses only the padding of the last sector
      for (const p of key === 'msi' ? [0.6, 0.8] : [0.3, 0.6, 0.9]) {
        const c = b.subarray(0, Math.floor(b.length * p));
        const m = parse(c, 'en');
        expect(m.fmt).toBe(fmt(key).name);
        expect({ p, status: check(m, c).status }).toEqual({ p, status: 'broken' });
      }
    });
});
