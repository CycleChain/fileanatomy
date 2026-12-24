// The Disassembly panel: on first opening it loads the decoder, finds the entry point and named functions in
// the headers of the file shown, lists one function's instructions, and selects a line's bytes in the hex view.
import type { Context } from 'cyclewire';
import { esc } from '../../core/bytes';
import type { Lang } from '../../core/i18n';
import { translator } from '../../core/i18n';
import type { Code } from '../../view/disasm';
import { findCodes, fnOptions, listingHtml, MAX_INSNS, readListing } from '../../view/disasm';
import { loadDecoder } from '../disasm';
import { keys as viewerKeys, state } from './viewer';

const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en') as Lang;
const $ = (id: string) => document.getElementById(id)!;

/** The file the panel was filled for and what its headers say. */
let shown: { b: Uint8Array; codes: Code[]; code: Code | null } | null = null;

/** Puts a short message in the panel and announces it (the listing itself is not a live region). */
function note(html: string) {
  $('dis-l').innerHTML = `<p class=dnote>${html}</p>`;
  status($('dis-l').textContent!);
}

const status = (text: string) => ($('dis-st').textContent = text);

/** Puts the functions of the code now shown in their picker. */
function functions() {
  const code = shown!.code;
  const sel = $('dis-fn') as HTMLSelectElement;
  sel.innerHTML = code ? fnOptions(code, lang()) : '';
  sel.disabled = !code;
  $('dis-arch').textContent = code && shown!.codes.length < 2 ? code.arch : '';
}

/** Fills the panel for the file now shown, listing function `fi`. */
async function fill(fi?: number) {
  const t = translator(lang());
  const s = await state().catch(() => null);
  const sel = $('dis-fn') as HTMLSelectElement;
  if (!s) {
    sel.disabled = true;
    return note(t('Open a PE, COFF, ELF or Mach-O file to see its code.', 'Kodunu görmek için bir PE, COFF, ELF ya da Mach-O dosyası açın.'));
  }
  if (shown?.b !== s.b) {
    const codes = findCodes(s.b);
    shown = { b: s.b, codes, code: codes[0] ?? null };
    $('dis-sw').hidden = codes.length < 2;
    $('dis-sl').innerHTML = codes.map((c, i) => `<option value="${i}">${esc(c.cpu)}</option>`).join('');
    functions();
    fi = 0;
  }
  const code = shown.code;
  if (!code)
    return note(
      esc(/^(PE|COFF|ELF|Mach-O)/.test(s.m.fmt)
        ? t(
          `No x86 or AArch64 code found in this ${s.m.fmt} file. The panel does not decode other processors.`,
          `Bu ${s.m.fmt} dosyasında x86 ya da AArch64 kodu bulunamadı. Panel başka işlemcilerin kodunu çözmez.`,
        )
        : t(
          `The panel reads the code of PE, COFF, ELF and Mach-O files, and this file is ${s.m.fmt}.`,
          `Panel PE, COFF, ELF ve Mach-O dosyalarının kodunu okur; bu dosya ${s.m.fmt}.`,
        )),
    );
  if (fi !== undefined) sel.value = String(fi);
  const fn = code.fns[Number(sel.value)] ?? code.fns[0]!;
  $('dis-l').setAttribute('aria-busy', 'true');
  try {
    const dec = await loadDecoder();
    if (shown?.code !== code) return; // another file arrived while the decoder loaded
    // at most 15 bytes per x86 instruction, so this is enough for MAX_INSNS of them
    const bytes = s.b.subarray(fn.o, Math.min(fn.end, fn.o + MAX_INSNS * 15));
    const ins = readListing(dec(code.arch, bytes, fn.addr, MAX_INSNS), fn, code.refs);
    $('dis-l').innerHTML = listingHtml(code, ins, s.b, lang());
    $('dis-l').querySelector('tbody tr')?.setAttribute('tabindex', '0');
    status(`${sel.selectedOptions[0]?.textContent ?? fn.name}: ${t(`${ins.length} instructions.`, `${ins.length} komut.`)} ${$('dis-l').querySelector('.dnote')?.textContent ?? ''}`);
  } catch {
    note(esc(t('The disassembler could not be loaded. Check the connection and open the panel again.', 'Disassembler yüklenemedi. Bağlantıyı denetleyip paneli yeniden açın.')));
  } finally {
    $('dis-l').removeAttribute('aria-busy');
  }
}

/** Refills the open panel when the viewer shows another file (a preset, a dropped file, an embedded one).
 * The viewer rewrites #read on every load; a closed panel refills when it is opened again. */
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  new MutationObserver(async () => {
    if (!($('dis') as HTMLDetailsElement).open) return;
    const s = await state().catch(() => null);
    if (s && s.b !== shown?.b) await fill();
  }).observe($('read'), { childList: true });
}

/** The summary was clicked: the panel loads when it opens. */
export async function open({ element }: Context) {
  watch();
  // a real click or Enter runs this before the details element toggles (a scripted click() runs it after): wait a task
  await new Promise((r) => setTimeout(r));
  if ((element.closest('details') as HTMLDetailsElement | null)?.open) await fill();
}

export async function fn({ element }: Context) {
  await fill(Number((element as HTMLSelectElement).value));
}

/** Another slice of a fat Mach-O file: it opens at the same function when it has one. */
export async function slice({ element }: Context) {
  const code = shown?.codes[Number((element as HTMLSelectElement).value)];
  if (!code) return;
  const was = shown!.code!.fns[Number(($('dis-fn') as HTMLSelectElement).value)]?.name;
  shown!.code = code;
  functions();
  await fill(Math.max(0, code.fns.findIndex((f) => f.name === was)));
}

/** Selects the bytes of instruction row `row` in the hex view. */
async function choose(row: HTMLElement) {
  const s = await state();
  if (!s) return;
  if (s.b !== shown?.b) return fill(); // a new file replaced the one listed
  const o = Number(row.dataset.o);
  const n = Number(row.dataset.n);
  for (const r of row.parentElement!.querySelectorAll('tr[aria-current]')) r.removeAttribute('aria-current');
  row.setAttribute('aria-current', 'true');
  // the viewer extends a byte range by one with Shift + arrow; start it one byte short so it ends on [o, o + n)
  s.range = { from: o, to: o + n - 2 };
  await viewerKeys({ event: new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }), target: $('hex'), element: $('hex') } as unknown as Context);
  // the hex view sits above the panel: bring it back when it is scrolled out, so the selection is seen
  if ($('hex').getBoundingClientRect().bottom < 80) $('hex').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

export async function pick({ target }: Context) {
  const row = (target as Element).closest<HTMLElement>('tr[data-o]');
  if (row) await choose(row);
}

/** Arrow keys move between lines (one is in the tab order at a time), Enter or Space selects one. */
export async function keys({ event, target }: Context) {
  const row = (target as Element).closest<HTMLElement>('tr[data-o]');
  const k = (event as KeyboardEvent).key;
  if (!row) return;
  // Space would scroll the list and arrows would scroll it on top of the focus move
  if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') (event as KeyboardEvent).preventDefault();
  if (k === 'Enter' || k === ' ') return choose(row);
  const next = (k === 'ArrowDown' ? row.nextElementSibling : k === 'ArrowUp' ? row.previousElementSibling : null) as HTMLElement | null;
  if (!next) return;
  row.setAttribute('tabindex', '-1');
  next.setAttribute('tabindex', '0');
  next.focus();
}
