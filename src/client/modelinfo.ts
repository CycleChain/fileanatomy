// The note and model-card link under the model picker; shared by the settings and the stored-prefs replay.
import { translator } from '../core/i18n';
import type { Lang } from '../core/i18n';

/** The hardware note for a model choice. */
function modelNote(gb: number, recommended: boolean, l: Lang) {
  const tr = translator(l);
  const n = gb.toLocaleString(l, { maximumFractionDigits: 1 });
  if (recommended) return tr(`The recommended model needs about ${n} GB of GPU memory and works on most laptops from the last few years.`, `Önerilen model yaklaşık ${n} GB GPU belleği ister ve son birkaç yılın çoğu dizüstünde çalışır.`);
  const level =
    gb <= 2
      ? tr('Most recent laptops can run it.', 'Son yılların çoğu dizüstü bilgisayarı çalıştırabilir.')
      : gb <= 4
        ? tr('Needs a capable GPU: a recent dedicated card or Apple silicon with 16 GB of memory.', 'Güçlü bir GPU ister: yeni bir harici ekran kartı ya da 16 GB belleğe sahip Apple silicon.')
        : tr('Needs a strong GPU: a dedicated card with this much video memory, or Apple silicon with 32 GB or more.', 'Güçlü bir GPU ister: bu kadar video belleğine sahip bir ekran kartı ya da 32 GB ve üzeri Apple silicon.');
  return tr(
    `Needs about ${n} GB of GPU memory (VRAM). ${level} With too little memory the tab can freeze or crash, and the download is of a similar size.`,
    `Yaklaşık ${n} GB GPU belleği (VRAM) ister. ${level} Bellek yetmezse sekme donabilir ya da çökebilir; indirme boyutu da benzerdir.`,
  );
}

/** Shows the GPU note and the model card of the selected model. The HTML's own selected option is the recommended one. */
export function showModel(sel: HTMLSelectElement) {
  const opt = sel.selectedOptions[0];
  if (!opt) return;
  const l: Lang = document.documentElement.lang === 'tr' ? 'tr' : 'en';
  const note = document.getElementById('amodelw');
  if (note) note.textContent = modelNote(Number(opt.dataset.gb), opt.defaultSelected, l);
  const card = document.getElementById('amodelc') as HTMLAnchorElement | null;
  if (card && opt.dataset.card) card.href = opt.dataset.card;
}
