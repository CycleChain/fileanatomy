import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { diagnose } from '../src/core/diagnose';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { FORMATS, parse } from '../src/formats';
import { load } from './helpers';

const UNUSABLE = ['not a usable number', 'kullanılabilir bir sayı değil'] as const;
const NAN = ['NaN (not a number)', 'NaN (sayı değil)'] as const;
const INF = ['infinity', 'sonsuz'] as const;
const NEG = ['-infinity', '-sonsuz'] as const;
type Words = readonly [en: string, tr: string];

const bytes = (n: number, set: (v: DataView) => void) => {
  const v = new DataView(new ArrayBuffer(n));
  set(v);
  return [...new Uint8Array(v.buffer)];
};
const f32 = (x: number, le = true) => bytes(4, (v) => v.setFloat32(0, x, le));
const f64 = (x: number, le = true) => bytes(8, (v) => v.setFloat64(0, x, le));
const u16 = (x: number) => bytes(2, (v) => v.setUint16(0, x));
const u32 = (x: number, le = false) => bytes(4, (v) => v.setUint32(0, x, le));
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** Everything the viewer can show of a file. */
function texts(b: Uint8Array, lang: Lang) {
  const m = parse(b, lang);
  const d = diagnose(m, b, translator(lang));
  return [
    m.err, m.note ?? '', d.summary,
    ...m.fields.flatMap((f) => [f.name, f.val, f.desc, ...(f.bits ?? []).flatMap((x) => [x.name, x.desc ?? ''])]),
    ...m.groups.map((g) => g.name), ...(m.tour ?? []).map((s) => s.say),
    ...(m.traits ?? []).flatMap((x) => [x.name, x.detail ?? '', x.why]), ...d.findings.flatMap((x) => [x.title, x.detail]),
  ];
}

// texts that hold such a word for a good reason; what is left must have none
const WORDS = /NaN \((not a number|sayı değil)\)/g;
const CP437 = /∞/g; // a file name in code page 437 or Mac Roman, where it is an ordinary character
const LEGAL: Record<string, RegExp> = {
  macho: /undefined (external |references?|symbols?)|\d undefined/g,
  dicom: /undefined length|^undefined \(until/g,
  class: /\bNaN (gives|−1|1)|-?Infinity/g, // fcmpl and its kin, and float constants
  wasm: /f(32|64)\.const -?(NaN|Infinity)/g,
  zip: CP437, apk: CP437, docx: CP437, xlsx: CP437, pptx: CP437, aiff: CP437, caf: CP437,
};
const BAD = /\bNaN|0xNAN|Infinity|∞|\bundefined\b|\[object|Invalid Date/;
const wrong = (id: string, b: Uint8Array, lang: Lang) => texts(b, lang).find((s) => BAD.test(s.replace(WORDS, '').replace(LEGAL[id] ?? /$^/g, '')));

/** Checks one damaged file: the field at `o` (when given) and some text say the words, and no text has a bare NaN. */
function says(id: string, b: Uint8Array, words: Words, o?: number) {
  const counts = (['en', 'tr'] as const).map((lang, i) => {
    const m = parse(b, lang);
    if (o === undefined) expect(texts(b, lang).some((s) => s.includes(words[i]!))).toBe(true);
    else expect(m.fields.find((f) => f.o <= o && o < f.o + f.n)?.val).toContain(words[i]!);
    expect(wrong(id, b, lang)).toBeUndefined();
    return [m.fields.length, m.tour?.length];
  });
  expect(counts[0]).toEqual(counts[1]!);
}

// sample, English field name, offset in the field, bytes written there, what its value then says
const DAMAGE: [string, string, number, number[], Words][] = [
  ['md2/sample.md2', 'Translate', 0, f32(NaN), ['not a usable number, -', 'kullanılabilir bir sayı değil, -']],
  ['md2/sample.md2', 'Scale', 4, f32(Infinity), UNUSABLE],
  ['md2/sample.md2', 'Command 0 vertex 0', 4, f32(NaN), ['t not a usable number', 't kullanılabilir bir sayı değil']],
  ['mdl/sample.mdl', 'Scale', 0, f32(NaN), ['(not a usable number, 0.125, 0.125)', '(kullanılabilir bir sayı değil, 0.125, 0.125)']],
  ['mdl/sample.mdl', 'Origin', 8, f32(-Infinity), UNUSABLE],
  ['mdl/sample.mdl', 'Bounding radius', 0, f32(NaN), UNUSABLE],
  ['mdl/sample.mdl', 'Eye position', 4, f32(NaN), UNUSABLE],
  ['mdl/sample.mdl', 'Size', 0, f32(Infinity), UNUSABLE],
  ['mdl/presets/skin-group.mdl', 'Interval 1', 0, f32(NaN), UNUSABLE],
  ['max3ds/sample.3ds', 'Vertex 0', 8, f32(Infinity), ['-1, -1, not a usable number', '-1, -1, kullanılabilir bir sayı değil']],
  ['max3ds/sample.3ds', 'UV 1', 0, f32(NaN), UNUSABLE],
  ['max3ds/sample.3ds', 'Axis X', 0, f32(NaN), UNUSABLE],
  ['max3ds/sample.3ds', 'Origin', 8, f32(NaN), UNUSABLE],
  ['max3ds/sample.3ds', 'Value', 0, f32(NaN), UNUSABLE],
  ['rws/presets/rw31.dff', 'Lighting', 4, f32(NaN), ['ambient 1 · specular not a usable number · diffuse 1', 'ortam 1 · yansıma kullanılabilir bir sayı değil · dağınık 1']],
  ['rws/presets/rw31.dff', 'Frame 0 rotation', 16, f32(NaN), ['[0, not a usable number, 0]', '[0, kullanılabilir bir sayı değil, 0]']],
  ['rws/presets/rw31.dff', 'Frame 0 position', 0, f32(-Infinity), UNUSABLE],
  ['rws/presets/rw31.dff', 'Morph target 0 bounding sphere', 12, f32(NaN), UNUSABLE],
  ['caf/sample.caf', 'Sample rate', 0, f64(NaN, false), UNUSABLE],
  ['heapspak/presets/wide.pak', 'Data position', 0, f64(NaN), UNUSABLE],
  ['mkv/sample.mkv', 'Duration value', 0, f64(NaN, false), NAN],
  ['mkv/sample.mkv', 'Duration value', 0, f64(-Infinity, false), NEG],
  ['mkv/sample.mkv', 'Duration value', 0, f64(1e305, false), ['1e+305', '1e+305']],
  ['mkv/presets/flac-audio.mka', 'SamplingFrequency value', 0, f64(Infinity, false), INF],
  ['nbt/sample.nbt', '[0]', 0, f64(NaN, false), NAN],
  ['nbt/sample.nbt', '[2]', 0, f64(-Infinity, false), NEG],
  ['fbx/sample.fbx', 'Property 5', 1, f64(NaN), ['D · NaN (not a number)', 'D · NaN (sayı değil)']],
  ['tiff/sample.tif', 'FNumber data', 4, [0, 0, 0, 0], ['14/0 (no value)', '14/0 (değer yok)']],
  ['tiff/sample.tif', 'ExposureTime data', 4, [0, 0, 0, 0], ['1/0 (no value)', '1/0 (değer yok)']],
  ['heic/sample.heic', 'FocalLength data', 4, [0, 0, 0, 0], ['57/0 (no value)', '57/0 (değer yok)']],
  ['pdf/sample.pdf', 'Entry 1', 11, chars('0000x'), ['gen not a usable number', 'nesil kullanılabilir bir sayı değil']],
];

test('a stored number that has no value is said in words, and the rest of a vector stays', async () => {
  for (const [file, name, at, put, words] of DAMAGE) {
    const b = (await load(file)).slice();
    const f = parse(b, 'en').fields.find((x) => x.name === name && x.n >= at + put.length);
    if (!f) throw new Error(`${file} has no ${name}`);
    b.set(put, f.o + at);
    says(file.split('/')[0]!, b, words, f.o);
  }
});

test('names built from a stored number stay readable', async () => {
  const wasm = (await load('wasm/presets/shared-memory.wasm')).slice();
  const op = parse(wasm, 'en').fields.find((f) => f.name.startsWith('i32.load offset='))!;
  wasm[op.o + 1] = 0x3f;
  says('wasm', wasm, ['align=2^63', 'align=2^63']);

  const avi = (await load('avi/presets/pcm-audio.avi')).slice();
  avi.set(chars('xx'), Buffer.from(avi).lastIndexOf('00wb', Buffer.from(avi).indexOf('idx1')));
  says('avi', avi, ['Stream ? audio data', '?. akış ses verisi']);

  // a struct whose type index points past the type table
  const blend = (await load('blend/sample.blend')).slice();
  const v = new DataView(blend.buffer);
  let q = Buffer.from(blend).indexOf('STRC') + 8;
  for (let i = 0; i < 171; i++) q += 4 + 4 * v.getUint16(q + 2, true);
  v.setUint16(q, 0xffff, true);
  says('blend', blend, ['171 · ?', '171 · ?']);

  const text = async (file: string, a: string, z: string) => new TextEncoder().encode(new TextDecoder().decode(await load(file)).replace(a, z));
  says('fbx', await text('fbx/presets/ascii-v7400.fbx', 'Vertices: *24', 'Vertices: *' + '9'.repeat(400)), ['24 values, far more declared', '24 değer, bildirilen çok daha fazla']);
  says('gltf', await text('gltf/presets/embedded.gltf', '"scene": 0', '"scene": 1e999'), UNUSABLE);
  says('gltf', await text('gltf/presets/embedded.gltf', '"scene": 0', '"scene": [-1e999, null]'), ['[not a usable number,null]', '[kullanılabilir bir sayı değil,null]']);
  const glb = (await load('gltf/sample.glb')).slice();
  glb.set(chars('{} '), Buffer.from(glb).indexOf('"count":24') + 7);
  glb.set(chars(':{}'), Buffer.from(glb).indexOf('"count"') + 7);
  says('gltf', glb, ['(? × VEC3 float)', '(? × VEC3 float)']);
  // glTF 1.0 names objects by ID; a number too large to hold is not the JSON word null
  const v1 = (await load('gltf/presets/binary-v1.glb')).slice();
  v1.set(chars('1e999'.padEnd(17)), Buffer.from(v1).indexOf('"program":"program_diffuse"') + 10);
  says('gltf', v1, ['the program not a usable number.', 've kullanılabilir bir sayı değil programı']);
  const plane = (await load('gltf/presets/plane.glb')).slice();
  plane.set(f32(NaN), 884);
  says('gltf', plane, ['y not a usable number, z', 'y kullanılabilir bir sayı değil, z']);
});

test('no unit, code or wrong sum follows a number that has no value', async () => {
  const chunk = (id: number, x: number[]): number[] => [id & 255, id >> 8, ...u32(x.length + 6, true), ...x];
  const camera = chunk(0x4000, [67, 0, ...chunk(0x4700, [1, 2, 3, 4, 5, 6, NaN, Infinity].flatMap((x) => f32(x)))]);
  says('max3ds', new Uint8Array(chunk(0x4d4d, [...chunk(2, u32(3, true)), ...chunk(0x3d3d, [...chunk(0x3d3e, u32(3, true)), ...camera])])),
    ['roll not a usable number, lens not a usable number.', 'yuvarlanma kullanılabilir bir sayı değil, mercek kullanılabilir bir sayı değil.']);

  // ImageWidth as a FLOAT, the Exif pointer as ASCII
  const tiff = new Uint8Array([...chars('II*\0'), ...u32(8, true), 2, 0, 0, 1, 11, 0, ...u32(1, true), ...f32(NaN), 0x69, 0x87, 2, 0, ...u32(4, true), ...chars('ABC\0'), ...u32(0)]);
  expect(parse(tiff, 'en').fields.find((f) => f.name === 'ImageWidth')!.val).toBe('not a usable number');
  expect(parse(tiff, 'tr').fields.find((f) => f.name === 'ExifIFDPointer')!.val).toBe('ABC');

  // an alignment exponent with bits 6 and 31 set stays positive
  const wasm = (await load('wasm/presets/shared-memory.wasm')).slice();
  const op = parse(wasm, 'en').fields.find((f) => f.name.startsWith('i32.load offset='))!;
  wasm.set([0xc0, 0x80, 0x80, 0x80, 0x08, 0], op.o + 1);
  says('wasm', wasm, ['align=2^2147483648', 'align=2^2147483648']);

  const mdl = (await load('mdl/sample.mdl')).slice();
  mdl.set(f32(NaN), 8);
  says('mdl', mdl, ['A scale or origin is not a usable number, so its position cannot be computed.', 'Bir ölçek ya da orijin değeri kullanılabilir bir sayı değil; konumu hesaplanamaz.']);

  const mkv = (await load('mkv/sample.mkv')).slice();
  mkv.set(f64(Infinity, false), parse(mkv, 'en').fields.find((f) => f.name === 'Duration value')!.o);
  says('mkv', mkv, ['64-bit float: infinity. That gives no length.', '64 bitlik kayan nokta sayısı: sonsuz. Bu, bir süre vermez.']);

  const gltf = new TextDecoder().decode(await load('gltf/presets/embedded.gltf')).replace('"componentType": 5126', '"componentType": 1e999');
  says('gltf', new TextEncoder().encode(gltf), ['component type not a usable number,', 'bileşen türü kullanılabilir bir sayı değil;']);
});

test('floats that no sample holds are said in words too', async () => {
  const box = (type: string, ...body: number[][]): number[] => { const x = body.flat(); return [...u32(8 + x.length), ...chars(type), ...x]; };
  // a version 2 QuickTime sound description keeps its rate as a double
  const sound = box('mp4a', Array(6).fill(0), u16(1), u16(2), Array(18).fill(0), u32(72), f64(NaN, false), u32(2), u32(0x7f000000), Array(16).fill(0));
  says('mov', new Uint8Array([...box('ftyp', chars('qt  '), u32(0), chars('qt  ')), ...box('moov', box('trak', box('mdia', box('minf', box('stbl', box('stsd', u32(0), u32(1), sound))))))]), UNUSABLE);

  const chunk = (id: string, ...x: number[][]) => [...chars(id), ...u32(x.flat().length), ...x.flat()];
  const aiff = [...chars('AIFC'), ...chunk('COMM', u16(1), u32(4), u16(8), [0x40, 0x0b, 0xfa, 0, 0, 0, 0, 0, 0, 0], chars('NONE'), [0, 0]), ...chunk('PEAK', u32(1), u32(0), f32(NaN, false), u32(0)), ...chunk('SSND', Array(12).fill(0))];
  says('aiff', new Uint8Array([...chars('FORM'), ...u32(aiff.length), ...aiff]), UNUSABLE);

  // one IFD with a FLOAT list and a DOUBLE
  const tiff = [...chars('II*\0'), ...u32(8, true), 2, 0, 0x54, 1, 11, 0, ...u32(2, true), ...u32(38, true), 0x55, 1, 12, 0, ...u32(1, true), ...u32(46, true), ...u32(0), ...f32(1.5), ...f32(NaN), ...f64(Infinity)];
  says('tiff', new Uint8Array(tiff), ['1.5, not a usable number', '1.5, kullanılabilir bir sayı değil'], 38);
  says('tiff', new Uint8Array(tiff), UNUSABLE, 46);

  // a Visual FoxPro table with one double column
  const dbf = new Uint8Array(32 + 32 + 1 + 263 + 9 + 1);
  dbf.set([0x30, 126, 12, 11, 1, 0, 0, 0, 328 & 255, 328 >> 8, 9]);
  dbf.set(chars('D'), 32);
  dbf.set(chars('B'), 43);
  dbf[48] = 8;
  dbf[64] = 0x0d;
  dbf.set([0x20, ...f64(NaN), 0x1a], 328);
  says('dbf', dbf, UNUSABLE);

  // explicit VR, little-endian: an FL list and an FD
  const el = (g: number, e: number, vr: string, x: number[]) => [g & 255, g >> 8, e & 255, e >> 8, ...chars(vr), x.length, 0, ...x];
  const uid = el(2, 0x10, 'UI', chars('1.2.840.10008.1.2.1\0'));
  says('dicom', new Uint8Array([...Array(128).fill(0), ...chars('DICM'), ...uid, ...el(0x18, 0x9087, 'FD', f64(Infinity)), ...el(0x18, 0x9999, 'FL', [...f32(1.5), ...f32(NaN)])]), ['1.5\\NaN (not a number)', '1.5\\NaN (sayı değil)']);

  const db = new Database(':memory:');
  db.run('CREATE TABLE t (x REAL)');
  db.run('INSERT INTO t VALUES (-9e999)');
  says('sqlite', new Uint8Array(db.serialize()), NEG);

  // SamplingFrequency in 3 bytes: no float has that size
  const mk = (id: number[], x: number[]) => [...id, 0x80 | x.length, ...x];
  says('mkv', new Uint8Array([...mk([0x1a, 0x45, 0xdf, 0xa3], mk([0x42, 0x82], chars('matroska'))), ...mk([0x18, 0x53, 0x80, 0x67], mk([0x16, 0x54, 0xae, 0x6b], mk([0xae], mk([0xe1], mk([0xb5], [1, 2, 3])))))]), UNUSABLE);

  // the version of a certificate stretched to 7 bytes
  const der = await load('x509/presets/rsa.der');
  const at = Buffer.from(der).indexOf(Buffer.from([0xa0, 3, 2, 1, 2]));
  const cert = new Uint8Array([...der.slice(0, at), 0xa0, 9, 2, 7, 1, 2, 3, 4, 5, 6, 7, ...der.slice(at + 5)]);
  for (const o of [2, 6]) new DataView(cert.buffer).setUint16(o, new DataView(cert.buffer).getUint16(o) + 6);
  const pem = `-----BEGIN CERTIFICATE-----\n${Buffer.from(cert).toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`;
  says('x509', new TextEncoder().encode(pem), ['01:02:03:04:05:06:07 (49 bit)', '01:02:03:04:05:06:07 (49 bit)']);
});

test('no sample, whole or damaged, shows a bare NaN, Infinity or undefined', async () => {
  let s = 1;
  const next = (n: number) => (s = (Math.imul(s, 48271) >>> 0) % 0x7fffffff) % n;
  const put = [f32(NaN), f32(NaN, false), f64(NaN), f64(NaN, false), f32(Infinity), f64(-Infinity, false), Array(8).fill(0), Array(4).fill(255)];
  const found: string[] = [];
  for (const { sample } of FORMATS) {
    const id = sample.split('/')[0]!;
    const dir = sample.slice(0, sample.lastIndexOf('/') + 1);
    const presets = await Array.fromAsync(new Bun.Glob('presets/*').scan({ cwd: `samples/${dir}` }));
    for (const file of [sample, ...presets.sort().map((x) => dir + x)]) {
      const whole = await load(file);
      const fields = parse(whole, 'en').fields;
      for (let i = 0; i < 16; i++) {
        const b = whole.slice();
        const x = put[next(put.length)]!;
        const wide = fields[next(fields.length)]!;
        if (i) b.set(x.slice(0, b.length - wide.o), wide.o);
        const bad = wrong(id, i > 13 ? b.slice(0, wide.o + (wide.n >> 1)) : b, i & 1 ? 'tr' : 'en');
        if (bad) found.push(`${file} ${i ? `${wide.name} at ${wide.o}` : 'as it is'}: ${bad.slice(0, 200)}`);
      }
    }
  }
  expect(found).toEqual([]);
});
