// The bit boxes of a flags field: what each bit means, and a preview of the value when bits are flipped.
import { esc, H2 } from '../core/bytes';
import { translator } from '../core/i18n';
import type { Lang } from '../core/i18n';
import type { Bit, Field } from '../core/model';

// shortcut: fields over 8 bytes get no bit boxes; no format names bits that wide yet
export const BITS_MAX = 8;

export const hasBits = (f: Field) => !!f.bits && f.n <= BITS_MAX;

/** Byte index in the field and mask of bit `at` of an `n`-byte integer. */
export const bitPos = (n: number, le: boolean, at: number) => [le ? at >> 3 : n - 1 - (at >> 3), 1 << (at & 7)] as const;

export const bitOn = (v: Uint8Array, le: boolean, at: number) => {
  const [j, m] = bitPos(v.length, le, at);
  return (v[j]! & m) !== 0;
};

/** A copy of `v` with bit `at` flipped. */
export function flip(v: Uint8Array, le: boolean, at: number) {
  const c = v.slice();
  const [j, m] = bitPos(v.length, le, at);
  c[j]! ^= m;
  return c;
}

/** The unsigned value of a part. */
export function partValue(v: Uint8Array, le: boolean, p: Bit) {
  let x = 0;
  for (let i = (p.w ?? 1) - 1; i >= 0; i--) x = x * 2 + (bitOn(v, le, p.at + i) ? 1 : 0);
  return x;
}

/** The field's integer, as hex digits most significant first. */
export const intHex = (v: Uint8Array, le: boolean) => (le ? [...v].reverse() : [...v]).map((x) => H2[x]).join('');

const range = (p: Bit) => ((p.w ?? 1) > 1 ? `${p.at + p.w! - 1}–${p.at}` : String(p.at));

/** The bit panel for field `f` showing bytes `v` (the file's bytes are `orig`). */
export function bitfield(f: Field, v: Uint8Array, orig: Uint8Array, lang: Lang) {
  const t = translator(lang);
  const le = f.le ?? true;
  const parts = f.bits!;
  const owner = new Int16Array(v.length * 8).fill(-1);
  parts.forEach((p, i) => {
    for (let k = 0; k < (p.w ?? 1); k++) if (p.at + k < owner.length) owner[p.at + k] = i;
  });
  const changed = v.some((x, i) => x !== orig[i]);
  const hex = intHex(v, le);
  let rows = '';
  for (let j = 0; j < v.length; j++) {
    let boxes = '';
    for (let b = 7; b >= 0; b--) {
      const at = (le ? j : v.length - 1 - j) * 8 + b;
      const pi = owner[at]!;
      const on = (v[j]! >> b) & 1;
      const name = pi >= 0 ? parts[pi]!.name : t('Reserved', 'Ayrılmış');
      const cls = `bb ${pi >= 0 ? 'bp' + (pi % 6) : 'rs'}${((v[j]! ^ orig[j]!) >> b) & 1 ? ' bx' : ''}`;
      boxes += `<button type=button class="${cls}" data-at=${at} aria-pressed=${on ? 'true' : 'false'} aria-label="${t('Bit', 'Bit')} ${at}: ${esc(name)}" title="${esc(name)}"><small>${at}</small>${on}</button>`;
    }
    rows += `<div class=bfr><span class=bfo>${H2[v[j]!]}</span>${boxes}</div>`;
  }
  const list = parts
    .map((p, i) => {
      const x = partValue(v, le, p);
      const named = p.vals?.[x];
      const val = (p.w ?? 1) > 1 ? String(x) + (named ? ` · ${esc(named)}` : '') : x ? t('on', 'açık') : t('off', 'kapalı');
      return `<li class=bp${i % 6}><i></i><b>${esc(p.name)}</b><span class=bfn>${t('bit', 'bit')} ${range(p)}</span><code>${val}</code>${p.desc ? `<small>${esc(p.desc)}</small>` : ''}</li>`;
    })
    .join('');
  // aria-live=off: flips update the panel in place and say one line through the status below, not the whole panel
  return `<section class=bf id=bits aria-live=off aria-label="${t('Bit field', 'Bit alanı')}" cw-action="viewer#bit" cw-on-keydown="viewer#bitKey">
<div class=bfh><b>${t('Bit field', 'Bit alanı')}</b><output class=bfv>0x${hex} · ${BigInt('0x' + hex)}</output>${
    changed ? `<span class=bfm>${t('modified', 'değiştirildi')}</span><button type=button class=cp data-reset>${t('Reset', 'Sıfırla')}</button>` : ''
  }</div>
<div class=bfg role=group aria-label="${t('Bits, most significant on the left; press one to flip it', 'Bitler, en anlamlısı solda; çevirmek için birine basın')}">${rows}</div>
<ul class=bfl>${list}</ul>
<p class=vh role=status aria-live=polite></p>
<p class=note>${changed ? t('Preview only: the file is unchanged. Esc resets.', 'Yalnızca önizleme: dosya değişmedi. Esc sıfırlar.') : t('Flip a bit to preview the value; the file is not changed.', 'Değeri önizlemek için bir biti çevirin; dosya değişmez.')}</p>
</section>`;
}
