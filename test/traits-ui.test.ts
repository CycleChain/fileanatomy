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

  test('grouped by kind in a fixed order, each with its reason and an evidence button', () => {
    const h = traitsPanel(
      model([
        { kind: 'overlay', name: 'Appended data (overlay)', detail: '16 byte', why: 'Past the end <b>.', o: 2048, n: 16 },
        { kind: 'compiler', name: 'MSVC', detail: '19.3', why: 'Rich header says so.', o: 128, n: 40 },
        { kind: 'embedded', name: 'PNG', why: 'Signature and parser agree.', o: 4096, n: 137 },
      ]),
      'en',
    );
    expect(h).toContain('<h2 class=dgt id=traits-h>Findings <span class=dgn>3</span></h2>');
    const heads = [...h.matchAll(/<h3 class=trk>.*?<\/svg>(.*?)<\/h3>/g)].map((x) => x[1]);
    expect(heads).toEqual(['Compiler', 'Embedded file', 'Appended data']);
    expect(h).toContain('<b>MSVC</b> <span>19.3</span>');
    expect(h).toContain('Past the end &lt;b&gt;.');
    expect(h).toContain('<button type=button class=pb data-to=128 data-tn=40>Show the evidence: 40 byte at 0x80</button>');
    // only embedded files open on their own; the index points into m.traits
    expect(h.match(/data-emb=/g)).toHaveLength(1);
    expect(h).toContain('data-emb=2>Open this embedded file</button>');
    expect(h).toContain('aria-hidden=true');
  });

  test('Turkish', () => {
    const h = traitsPanel(model([{ kind: 'installer', name: 'NSIS', why: 'x', o: 16, n: 28 }]), 'tr');
    expect(h).toContain('Bulgular');
    expect(h).toContain('Kurulum programı');
    expect(h).toContain('Kanıtı göster: 0x10 konumunda 28 byte');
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
