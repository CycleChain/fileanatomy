// The preset picker and the Disassembly panel in the page: markup from the templates, and the client actions
// run against a few stand-in elements (no browser here).
import { afterAll, expect, test } from 'bun:test';
import { FORMATS } from '../src/formats';
import { formatPage } from '../src/site/page';
import { load } from './helpers';

class El extends EventTarget {
  hidden = false;
  open = false;
  textContent = '';
  innerHTML = '';
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  cls = new Set<string>();
  kids: El[] = [];
  right = 0;
  classList = {
    remove: (c: string) => this.cls.delete(c),
    toggle: (c: string, on: boolean) => (on ? this.cls.add(c) : this.cls.delete(c)),
    contains: (c: string) => this.cls.has(c),
  };
  getAttribute = (k: string) => this.attrs.get(k) ?? null;
  setAttribute = (k: string, v: string) => this.attrs.set(k, v);
  removeAttribute = (k: string) => this.attrs.delete(k);
  focus = () => {};
  contains = (n: unknown): boolean => n === this || this.kids.some((k) => k.contains(n));
  getBoundingClientRect = () => ({ right: this.right });
}

const saved = { document: globalThis.document, MutationObserver: globalThis.MutationObserver };
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
  else Object.assign(globalThis, { [k]: v });
});

/** A picker: the current item and two others in the list, a toggle, and a control outside it. */
function picker(width: number) {
  const items = [new El(), new El(), new El()];
  items[0]!.setAttribute('aria-current', 'true');
  const list = new El();
  list.kids = items;
  list.hidden = true;
  list.right = 600; // the list's right edge when it opens to the toggle's right
  const cur = Object.assign(new El(), { querySelector: () => new El() });
  const sel = new El();
  sel.kids = [cur, list];
  const doc = Object.assign(new EventTarget(), {
    documentElement: { clientWidth: width },
    querySelectorAll: () => items,
    querySelector: (q: string) => (q.includes('pcur') ? cur : sel),
    getElementById: () => list,
  });
  globalThis.document = doc as unknown as Document;
  return { items, list, sel, outside: new El() };
}

const focusout = (to: unknown) => Object.assign(new Event('focusout'), { relatedTarget: to });

test('the preset list closes when focus leaves the picker, not when it moves inside it', async () => {
  const p = await import('../src/client/actions/preset');
  const { items, list, sel, outside } = picker(1280);
  p.toggle();
  expect(list.hidden).toBe(false);
  sel.dispatchEvent(focusout(items[2]));
  expect(list.hidden).toBe(false);
  sel.dispatchEvent(focusout(null)); // a click where the browser does not focus buttons: left to pointerdown
  expect(list.hidden).toBe(false);
  sel.dispatchEvent(focusout(outside)); // Tab to the compare form
  expect(list.hidden).toBe(true);
  // closed: the listener is gone with it
  list.hidden = false;
  sel.dispatchEvent(focusout(outside));
  expect(list.hidden).toBe(false);
});

test('the preset list opens below the toggle when it would pass the window edge', async () => {
  const p = await import('../src/client/actions/preset');
  const wide = picker(1280);
  p.toggle();
  expect(wide.list.cls.has('pdown')).toBe(false);
  const narrow = picker(375);
  p.toggle();
  expect(narrow.list.cls.has('pdown')).toBe(true);
  // below the toggle .psel is a block, so the list's static position is under the toggle's line, not centred on it
  const css = await Bun.file('src/site/style.css').text();
  expect(css).toMatch(/\.psel:has\(\.pdown\)\{[^}]*display:block/);
  expect(css).toMatch(/\.psel \.plist\.pdown\{[^}]*top:auto/);
});

test('the preset toggle is named by its visible choice; the listing is not a live region', async () => {
  const pe = FORMATS.find((x) => x.key === 'pe')!;
  const bytes = await load('pe/hello.exe');
  for (const [lang, prefix] of [['en', 'Preset: '], ['tr', 'Hazır örnek: ']] as const) {
    const h = await formatPage(lang, pe, bytes);
    const pcur = /<button[^>]*class="pcur"[^>]*>(.*?)<\/button>/.exec(h)!;
    expect(pcur[0]).not.toContain('aria-label');
    expect(pcur[1]).toContain(`<span class="vh">${prefix}</span><span class="pcl">`);
    expect(h).toMatch(/<div class="dlst" id="dis-l" cw-action/);
    expect(h).not.toMatch(/id="dis-l"[^>]*aria-live/);
    expect(h).toContain('<p class="vh" id="dis-st" role="status"></p>');
  }
});

test('arrow keys and Space on a listing row do not also scroll', async () => {
  const d = await import('../src/client/actions/disasm');
  const next = new El();
  const row = Object.assign(new El(), { closest: () => row, nextElementSibling: next, previousElementSibling: null });
  let prevented = 0;
  const event = { key: 'ArrowDown', preventDefault: () => prevented++ };
  await d.keys({ event, target: row } as never);
  expect(prevented).toBe(1);
  expect(next.getAttribute('tabindex')).toBe('0');
  await d.keys({ event: { ...event, key: 'Tab' }, target: row } as never);
  expect(prevented).toBe(1); // Tab still leaves the list
});

test('the open panel watches the viewer for a new file', async () => {
  const els = new Map<string, El>();
  globalThis.document = { getElementById: (id: string) => els.get(id) ?? els.set(id, new El()).get(id)! } as unknown as Document;
  const watched: [unknown, MutationObserverInit | undefined][] = [];
  globalThis.MutationObserver = class {
    constructor(public cb: () => void) {}
    observe(t: unknown, o?: MutationObserverInit) {
      watched.push([t, o]);
    }
  } as unknown as typeof MutationObserver;
  const d = await import('../src/client/actions/disasm');
  const details = new El(); // closed: nothing to fill yet
  await d.open({ element: { closest: () => details } } as never);
  await d.open({ element: { closest: () => details } } as never);
  expect(watched).toEqual([[els.get('read'), { childList: true }]]); // once, on the viewer's readout
});
