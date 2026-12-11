// Preset picker on a format page: the chosen sample shows, the others open to its right; each loads another sample of the format into the viewer.
import type { Context } from 'cyclewire';
import { openUrl } from './viewer';

const items = () => [...document.querySelectorAll<HTMLElement>('#plist button')];
const cur = () => document.querySelector<HTMLButtonElement>('#presets .pcur')!;
const list = () => document.getElementById('plist')!;
const others = () => items().filter((x) => x.getAttribute('aria-current') !== 'true');
const sel = () => document.querySelector<HTMLElement>('#presets .psel')!;

function outside(e: Event) {
  if (!(e.target as Element).closest('#presets .psel')) close(false);
}

/** Focus moved to a control outside the picker (Tab, Shift+Tab): close the list, so it does not cover that
 * control. No related target (a click where Safari does not focus buttons) is left to `outside`. */
function leave(e: Event) {
  const to = (e as FocusEvent).relatedTarget as Node | null;
  if (to && !sel().contains(to)) close(false);
}

function open() {
  const l = list();
  l.classList.remove('pdown');
  l.hidden = false;
  // to the toggle's right when it fits, else below it (see .pdown in style.css)
  l.classList.toggle('pdown', l.getBoundingClientRect().right > document.documentElement.clientWidth);
  cur().setAttribute('aria-expanded', 'true');
  others()[0]?.focus();
  document.addEventListener('pointerdown', outside);
  sel().addEventListener('focusout', leave);
}

function close(focus = true) {
  if (list().hidden) return;
  list().hidden = true;
  cur().setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', outside);
  sel().removeEventListener('focusout', leave);
  if (focus) cur().focus();
}

/** Marks `item` chosen, loads its sample and puts ?preset=<id> in the address (none for the page's own sample). */
async function choose(item: HTMLElement) {
  const all = items();
  for (const x of all) x.setAttribute('aria-current', String(x === item));
  cur().querySelector('.pcl')!.textContent = item.textContent;
  const url = new URL(location.href);
  if (item === all[0]) url.searchParams.delete('preset');
  else url.searchParams.set('preset', item.dataset.id!);
  history.replaceState(history.state, '', url);
  await openUrl(new URL(item.dataset.src!, location.href).href, item.dataset.name!, item.dataset.note!);
}

export function toggle() {
  if (list().hidden) open();
  else close();
}

export async function pick({ target }: Context) {
  const item = (target as Element).closest<HTMLElement>('#plist button');
  if (!item) return;
  close();
  await choose(item);
}

/** Esc closes; arrows, Home and End move between the open variants. */
export function keys({ event, target }: Context) {
  const e = event as KeyboardEvent;
  if (e.key === 'Escape') return close();
  if (list().hidden) return;
  const all = others();
  const i = all.indexOf(target as HTMLElement);
  const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  all[(to + all.length) % all.length]!.focus();
}

/** On load: the preset a shared link names. */
export async function fromUrl() {
  const id = new URLSearchParams(location.search).get('preset');
  const item = items().find((x) => x.dataset.id === id);
  if (item && item !== items()[0]) await choose(item);
}
