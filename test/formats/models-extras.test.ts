import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { loadPresets } from '../../src/site/presets';
import { expectCoverage, load } from '../helpers';

const NAME: Record<string, string> = { obj: 'OBJ', gltf: 'glTF', fbx: 'FBX', blend: 'Blender', max3ds: '3DS', gr2: 'Granny 3D', x509: 'X.509 / PEM' };
const status = (b: Uint8Array) => diagnose(parse(b, 'en'), b, translator('en')).status;

/** The integer a bits panel reads: the field's bytes in its byte order. */
const value = (b: Uint8Array, o: number, n: number, le: boolean) => {
  let v = 0n;
  for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(b[le ? o + n - 1 - i : o + i]!);
  return v;
};

describe('models family: presets, bit fields, truncation', () => {
  for (const key of Object.keys(NAME))
    test(`${key}: every preset parses whole and is healthy`, async () => {
      const list = await loadPresets(key);
      expect(list.length).toBeGreaterThanOrEqual(3);
      for (const p of list) {
        const b = await load(`${key}/${p.file}`);
        const m = parse(b, 'en');
        expect(m.fmt).toBe(NAME[key]!);
        expect(m.err).toBe('');
        expectCoverage(m, b.length);
        expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
        expect(diagnose(m, b, translator('en')).findings.filter((x) => x.level !== 'info')).toEqual([]);
        if (p.id !== 'sample') expect(b.length).toBeLessThan(64 * 1024);
      }
    });

  test('3DS face records name their edge visibility bits', async () => {
    const b = await load('max3ds/sample.3ds');
    const fs = parse(b, 'en').fields;
    const face = fs.find((x) => x.name === 'Face 0')!;
    const f = fs.find((x) => x.name === 'Face flags')!;
    expect(face.n).toBe(6);
    expect(face.bits).toBeUndefined();
    expect(f.o).toBe(face.o + 6);
    expect(f.n).toBe(2);
    expect(f.bits!.map((x) => x.at)).toEqual([0, 1, 2]);
    expect(f.le).toBe(true);
    expect(value(b, f.o, f.n, true) & 7n).toBe(7n); // all three edges visible
  });

  test('X.509 key usage bits on a DER certificate, none on PEM characters', async () => {
    const b = await load('x509/presets/rsa.der');
    const f = parse(b, 'en').fields.find((x) => x.name === 'Key usage bits')!;
    expect(f.val).toBe('digitalSignature, keyEncipherment');
    expect(f.n).toBe(1); // one content byte, so no byte order
    const v = value(b, f.o, f.n, false);
    const on = f.bits!.filter((x) => (v >> BigInt(x.at)) & 1n).map((x) => x.name);
    expect(on).toEqual(['digitalSignature', 'keyEncipherment']);
    const pem = await load('x509/sample.crt');
    expect(parse(pem, 'en').fields.some((x) => x.bits)).toBe(false);
  });

  const cut = ['x509/sample.crt', 'x509/presets/rsa.der', 'fbx/sample.fbx', 'fbx/presets/v7500.fbx', 'max3ds/sample.3ds', 'blend/presets/header-v1.blend', 'gltf/presets/embedded.gltf', 'fbx/presets/ascii-v6100.fbx', 'gltf/presets/binary-v1.glb', 'gltf/presets/json-v1.gltf'];
  for (const s of cut)
    test(`${s} cut at 30/60/90% is broken, whole it is healthy`, async () => {
      const b = await load(s);
      expect(status(b)).toBe('healthy');
      for (const pc of [0.3, 0.6, 0.9]) expect(status(b.subarray(0, Math.floor(b.length * pc)))).toBe('broken');
    });

  test('a blend cut exactly after a block, before ENDB, is broken', async () => {
    const b = await load('blend/presets/ptr64-le.blend');
    expect(status(b.subarray(0, b.length - 24))).toBe('broken');
  });

  test('3DS matcher still rejects every other sample', async () => {
    const m = FORMATS.find((f) => f.key === 'max3ds')!.match;
    for (const f of FORMATS) if (f.key !== 'max3ds') expect(m(await load(f.sample))).toBe(false);
  });
});
