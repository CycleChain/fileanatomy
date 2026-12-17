import { describe, expect, test } from 'bun:test';
import type { Model } from '../src/core/model';
import { strings } from '../src/core/strings';
import { stringRows, traitsPanel } from '../src/view/render';
import { parse } from '../src/formats';
import { load } from './helpers';

const model = (traits: Model['traits']): Model => ({ fmt: 'PE / EXE', err: '', fields: [], groups: [], traits });

describe('findings panel', () => {
  test('empty without findings', () => {
    expect(traitsPanel(model(undefined), 'en')).toBe('');
    expect(traitsPanel(model([]), 'en')).toBe('');
  });

  test('one row per finding in a fixed order of kinds, each with its reason and an evidence button', () => {
    const h = traitsPanel(
      model([
        { kind: 'overlay', name: 'Appended data (overlay)', detail: '16 byte', why: 'Past the end <b>.', o: 2048, n: 16 },
        { kind: 'compiler', name: 'MSVC', detail: '19.3', why: 'Rich header says so.', o: 128, n: 40 },
        { kind: 'embedded', name: 'PNG', why: 'Signature and parser agree.', o: 4096, n: 137 },
      ]),
      'en',
    );
    expect(h).toContain('<h2 class=dgt id=traits-h>Findings <span class=dgn>3</span></h2>');
    const heads = [...h.matchAll(/<p class=trk>.*?<\/svg>(.*?)<\/p>/g)].map((x) => x[1]);
    expect(heads).toEqual(['Compiler', 'Embedded file', 'Appended data']);
    expect(h).toContain('<b>MSVC</b> <span>19.3</span>');
    expect(h).toContain('Past the end &lt;b&gt;.');
    expect(h).toContain('<button type=button class=pb data-to=128 data-tn=40>Show the evidence <span>0x80 · 40 byte</span></button>');
    // only embedded files open on their own; the index points into m.traits
    expect(h.match(/data-emb=/g)).toHaveLength(1);
    expect(h).toContain('data-emb=2>Open this embedded file</button>');
    expect(h).toContain('aria-hidden=true');
  });

  test('Turkish', () => {
    const h = traitsPanel(model([{ kind: 'installer', name: 'NSIS', why: 'x', o: 16, n: 28 }]), 'tr');
    expect(h).toContain('Bulgular');
    expect(h).toContain('Kurulum programı');
    expect(h).toContain('Kanıtı göster <span>0x10 · 28 byte</span>');
  });

  test('a caveat shared by several findings is said once, under the list', async () => {
    const m = parse(await load('hello.exe'), 'tr');
    expect(m.traits!.filter((x) => x.notes).length).toBe(2);
    const h = traitsPanel(m, 'tr');
    expect(h.match(/Microsoft ürün kimliklerini belgelemez/g)).toHaveLength(1);
    expect(h.indexOf('class=trf')).toBeGreaterThan(h.indexOf('</ul>'));
  });

  test('an unconfirmed build is marked on its row; its caveat and the checksum warning join the one note', async () => {
    const b = (await load('hello.exe')).slice();
    // Rich entries are XOR-masked, so flipping the differing bits turns build 30159 into 30705; the checksum then no longer matches
    for (const o of [0x90, 0x98]) new DataView(b.buffer).setUint16(o, new DataView(b.buffer).getUint16(o, true) ^ 30159 ^ 30705, true);
    const m = parse(b, 'en');
    const h = traitsPanel(m, 'en');
    expect(h.match(/build 30705 is in the release table, as a likely match/g)).toHaveLength(2);
    expect(h.match(/class=trf>/g)).toHaveLength(1);
    for (const s of ['does not document the product ids', 'For a likely match', 'checksum does not match']) expect(h.split(s)).toHaveLength(2);
    expect(traitsPanel(parse(b, 'tr'), 'tr')).toContain('Rich sağlaması uyuşmuyor');
  });

  test('a PE with a ZIP appended lists overlay, embedded ZIP and the installer finding', async () => {
    const exe = await load('hello.exe');
    const zip = await load('sample.zip');
    const b = new Uint8Array(exe.length + zip.length);
    b.set(exe);
    b.set(zip, exe.length);
    const h = traitsPanel(parse(b), 'en');
    for (const s of ['Installer', 'Self-extracting archive', 'Embedded file', 'Appended data', 'Open this embedded file']) expect(h).toContain(s);
  });
});

describe('strings rows', () => {
  test('one row per string, with offset, encoding and escaped text', () => {
    const b = new Uint8Array([0x80, ...[...'<script>'].map((c) => c.charCodeAt(0)), 0x80, ...[...'Wide!!'].flatMap((c) => [c.charCodeAt(0), 0])]);
    const s = strings(b);
    const list = s.text.split('\n');
    const h = stringRows(s, list, [0, 1], 0, 2);
    expect(h).toBe(
      '<tr data-so=1 data-sn=8 aria-rowindex=1 tabindex=0><td class=n>0x1</td><td class=n title="ASCII">A</td><td class=v>&lt;script&gt;</td></tr>' +
        '<tr data-so=10 data-sn=12 aria-rowindex=2 tabindex=0><td class=n>0xA</td><td class=n title="UTF-16LE">U16</td><td class=v>Wide!!</td></tr>',
    );
    // a filtered list keeps each row's place in the filtered order
    expect(stringRows(s, list, [1], 0, 1)).toContain('data-so=10 data-sn=12 aria-rowindex=1');
  });
});
