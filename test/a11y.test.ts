// Accessibility regressions found in the screen-reader and theme check of the format pages: names, roles and
// states in the markup, and text colours that must keep 4.5:1 against the panel and page grounds in both themes.
import { describe, expect, test } from 'bun:test';
import { FORMATS, parse } from '../src/formats';
import { formatPage } from '../src/site/page';
import { findCode, listingHtml, readListing } from '../src/view/disasm';
import { listItems, listRows, ribbon } from '../src/view/render';
import { load } from './helpers';

const css = await Bun.file('src/site/style.css').text();

/** The light and dark values of a `--name:light-dark(#a,#b)` custom property (or one value for both). */
function token(name: string, scope = css): [string, string] {
  const m = new RegExp(`--${name}:(?:light-dark\\((#[0-9a-f]{6}),(#[0-9a-f]{6})\\)|(#[0-9a-f]{6}))`, 'i').exec(scope)!;
  return m[3] ? [m[3], m[3]] : [m[1]!, m[2]!];
}

function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe('colour contrast', () => {
  const grounds = [token('bg'), token('pn')];

  test('accent text and focus rings use the text-safe accent, not the raw selection orange', () => {
    const acc = token('acc');
    for (const [light, dark] of grounds) {
      expect(contrast(acc[0], light)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(acc[1], dark)).toBeGreaterThanOrEqual(4.5);
    }
    // #ff4f00 is 3.1:1 on the light panel: never as a text colour or a focus outline
    expect(css).not.toMatch(/[{;]color:var\(--sel\)/);
    expect(css).not.toMatch(/focus[^{]*\{outline:2px solid var\(--sel\)/);
    expect(css).toMatch(/button:focus-visible[^{]*\{outline:2px solid var\(--acc\)/);
  });

  test('text on the orange selection is dark (white is 3.3:1)', () => {
    expect(contrast('#111214', '#ff4f00')).toBeGreaterThanOrEqual(4.5);
    expect(css).toMatch(/\.h i\.sel,\.a b\.sel\{background:var\(--sel\);color:#111214\}/);
    expect(css).toMatch(/\.chex i\.cd\.cs\{background:var\(--sel\);color:#111214\}/);
  });

  test('diagnosis verdict colours', () => {
    const diag = /\.diag\{[^}]*\}/.exec(css)![0];
    for (const name of ['ok', 'wn', 'er']) {
      const [l, d] = token(name, diag);
      for (const [gl, gd] of grounds) {
        expect(contrast(l, gl)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(d, gd)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('code comments use the muted ink, not the highlighter grey (3.5:1 on the dark panel)', () => {
    expect(css).toContain('.code .shiki span[style*="#6A737D"]{color:var(--mu)}');
    const [l, d] = token('mu');
    expect(contrast(l, token('pn')[0])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(d, token('pn')[1])).toBeGreaterThanOrEqual(4.5);
  });
  test('highlighter colours under 4.5:1 on the light panel are replaced', () => {
    const pn = token('pn')[0];
    for (const [from, to] of [['#22863A', '#1b7a34'], ['#D73A49', '#c9303e'], ['#E36209', '#b04800']]) {
      expect(contrast(from!, pn)).toBeLessThan(4.5);
      expect(contrast(to!, pn)).toBeGreaterThanOrEqual(4.5);
      expect(css).toContain(`.code .shiki span[style*="--shiki-light:${from}"]{color:light-dark(${to},var(--shiki-dark))}`);
    }
  });

  test('treemap labels on the light field colours are dark', () => {
    for (const k of ['dat', 'chk', 'str']) {
      const [l] = token(k);
      expect(contrast(l, '#ffffff')).toBeLessThan(4.5);
      expect(contrast(l, '#111214')).toBeGreaterThanOrEqual(4.5);
    }
    expect(css).toContain('.btc.k-dat,.btc.k-chk,.btc.k-str{color:#111214}');
    // white on the header blue is 4.497:1; one step darker passes
    expect(contrast('#2d67f5', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(css).toContain('.btc.k-hdr{--c:#2d67f5}');
  });
});

test('a ribbon block narrower than a pixel widens while it has keyboard focus, so the ring is seen', () => {
  expect(css).toMatch(/\.seg:focus-visible\{min-width:8px;z-index:2\}/);
});

describe('names, roles and states', () => {
  test('the field list and its tabs are named; the ribbon is a named group; compare selects say which file', async () => {
    const pe = FORMATS.find((x) => x.key === 'pe')!;
    const bytes = await load('pe/hello.exe');
    for (const [lang, fields, file] of [['en', 'Fields', 'File'], ['tr', 'Alanlar', 'Dosya']] as const) {
      const h = await formatPage(lang, pe, bytes);
      expect(h).toContain(`id="lst" role="tabpanel" aria-labelledby="tab-lst"><table aria-label="${fields}">`);
      expect(h).toContain('id="arc" role="tabpanel" aria-labelledby="tab-arc"');
      expect(h).toContain('id="rib" role="group" aria-label=');
      expect(h).toMatch(new RegExp(`<label><span class="vh">${file} </span>A`));
    }
  });

  test('the chosen field row and ribbon block carry aria-current', async () => {
    const m = parse(await load('pe/hello.exe'), 'en');
    const sel = m.fields.findIndex((f) => f.n > 0 && f.gi === 1);
    const items = listItems(m);
    const rows = listRows(m, items, 0, items.length, 'en', sel);
    expect(rows.match(/aria-current=true/g)).toHaveLength(1);
    expect(rows).toContain(`<tr data-f=${sel} aria-rowindex=`);
    expect(rows).toMatch(new RegExp(`<tr data-f=${sel} [^>]*class=on aria-current=true>`));
    expect(ribbon(m, sel).match(/aria-current=true/g)).toHaveLength(1);
    expect(ribbon(m, sel)).toMatch(/class="seg on"[^>]*aria-current=true>/);
  });

  test('the disassembly table has a caption telling keyboard users how to move and select', async () => {
    const b = await load('pe/hello.exe');
    const c = findCode(b)!;
    const fn = c.fns[0]!;
    const ins = readListing('1 0 - nop', fn);
    expect(listingHtml(c, ins, b, 'en')).toContain('<caption class=vh>Instructions. Arrow keys move between lines, Enter or Space selects');
    expect(listingHtml(c, ins, b, 'tr')).toContain('<caption class=vh>Komutlar. Ok tuşları');
  });
});

test('the disassembly panel fills when opened by a real click or Enter, which run before the details toggle', async () => {
  const saved = { document: globalThis.document, MutationObserver: globalThis.MutationObserver };
  const els = new Map<string, Record<string, unknown>>();
  const el = (id: string) => els.get(id) ?? els.set(id, { textContent: '', innerHTML: '', disabled: false, dataset: {} }).get(id)!;
  globalThis.document = { getElementById: el, documentElement: { lang: 'en' } } as unknown as Document;
  globalThis.MutationObserver = class {
    observe() {}
  } as unknown as typeof MutationObserver;
  try {
    const d: typeof import('../src/client/actions/disasm') = await import('../src/client/actions/disasm' + '?a11y'); // its own instance: open() keeps module state
    const details = { open: false };
    const done = d.open({ element: { closest: () => details } } as never);
    details.open = true; // the browser toggles after the click handlers return
    await done;
    expect(el('dis-l').innerHTML).toContain('Open a PE, COFF, ELF or Mach-O file');
  } finally {
    Object.assign(globalThis, saved);
  }
});
