// Preset tabs on a format page: each loads another sample of the format into the viewer.
import type { Context } from 'cyclewire';
import { openUrl } from './viewer';

const tabs = () => [...document.querySelectorAll<HTMLElement>('#presets [role=tab]')];

/** Marks `tab` chosen, loads its sample and puts ?preset=<id> in the address (none for the page's own sample). */
async function choose(tab: HTMLElement) {
  const all = tabs();
  for (const x of all) {
    const on = x === tab;
    x.setAttribute('aria-selected', String(on));
    x.tabIndex = on ? 0 : -1;
  }
  const url = new URL(location.href);
  if (tab === all[0]) url.searchParams.delete('preset');
  else url.searchParams.set('preset', tab.dataset.id!);
  history.replaceState(history.state, '', url);
  await openUrl(new URL(tab.dataset.src!, location.href).href, tab.dataset.name!, tab.dataset.note!);
}

export async function pick({ target }: Context) {
  const tab = (target as Element).closest<HTMLElement>('[role=tab]');
  if (tab && tab.getAttribute('aria-selected') !== 'true') await choose(tab);
}

/** Arrow keys, Home and End move between tabs and load the one reached. */
export async function keys({ event, target }: Context) {
  const e = event as KeyboardEvent;
  const all = tabs();
  const i = all.indexOf(target as HTMLElement);
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  const tab = all[(to + all.length) % all.length]!;
  tab.focus();
  await choose(tab);
}

/** On load: the preset a shared link names. */
export async function fromUrl() {
  const id = new URLSearchParams(location.search).get('preset');
  const tab = tabs().find((x) => x.dataset.id === id);
  if (tab && tab !== tabs()[0]) await choose(tab);
}
