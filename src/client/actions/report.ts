// "Request this format": files a GitHub issue through the site's server, with the file only if
// the person ticks the box. Without the server (static hosting), opens a prefilled issue instead.
import type { Context } from 'cyclewire';
import { esc, H2 } from '../../core/bytes';
import { translator } from '../../core/i18n';
import { openedFile, state } from './viewer';

const REPO = 'https://github.com/CycleChain/fileanatomy';
const MB = 1024 * 1024;
const MAX = 10 * MB;
/** Past 10 MB only the ends go: headers and trailers identify a format (ZIP's end record, a PDF
 * trailer, an MP4 moov box, ID3v1), while the middle is mostly payload. */
const HEAD = 7 * MB;
const TAIL = 3 * MB;

/** The bytes to attach: the whole file, or its first 7 MB and last 3 MB with the range kept. */
export function trimmed(file: Blob): { blob: Blob; cut: string } {
  if (file.size <= MAX) return { blob: file, cut: '' };
  const tail = file.size - TAIL;
  return { blob: new Blob([file.slice(0, HEAD), file.slice(tail)]), cut: `0-${HEAD - 1},${tail}-${file.size - 1}` };
}

const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en');
const t = (en: string, tr: string) => translator(lang())(en, tr);

async function facts() {
  const file = openedFile();
  // the page's own sample is a supported format: only a file the person opened is described
  const s = file ? await state() : null;
  const name = file?.name ?? '';
  const dot = name.lastIndexOf('.');
  return {
    file,
    ext: dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) : '',
    guess: s?.m.fmt ?? '',
    size: s?.b.length ?? 0,
    head: s ? [...s.b.subarray(0, 32)].map((v) => H2[v]).join(' ') : '',
  };
}

/** The same issue as a prefilled GitHub form, for when the server cannot file it. */
function fallback(f: Awaited<ReturnType<typeof facts>>, note: string): string {
  const q = new URLSearchParams({
    title: `Format request: ${f.ext ? '.' + f.ext : 'file without extension'}`,
    labels: 'format-request',
    body: `Extension: .${f.ext}\nDetected as: ${f.guess}\nSize: ${f.size} bytes\nFirst bytes: ${f.head}\n\n${note}\n\n(You can drag the file into this box to attach it.)`,
  });
  return `${REPO}/issues/new?${q}`;
}

export async function open() {
  const f = await facts();
  document.getElementById('rq')?.remove();
  const d = document.createElement('dialog');
  d.id = 'rq';
  d.className = 'rq';
  const big = (f.file?.size ?? 0) > MAX;
  d.innerHTML = `<form method=dialog cw-on-submit="report#send" cw-prevent="submit">
<h2>${esc(t('Request this format', 'Bu formatı isteyin'))}</h2>
<p class=mu>${esc(t('This opens a public issue on our GitHub repository so we can add a parser. It includes:', 'Ayrıştırıcı ekleyebilmemiz için GitHub depomuzda herkese açık bir issue açılır. İçeriği:'))}</p>
${f.file ? '' : `<p class=mu>${esc(t('Tip: open a file of that format first, so its first bytes go with the request.', 'İpucu: önce o formatta bir dosya açın; ilk byte’ları istekle birlikte gider.'))}</p>`}<dl><dt>${esc(t('Extension', 'Uzantı'))}</dt><dd>${esc(f.ext ? '.' + f.ext : '—')}</dd><dt>${esc(t('Size', 'Boyut'))}</dt><dd>${f.size.toLocaleString(lang())} byte</dd><dt>${esc(t('First bytes', 'İlk byte’lar'))}</dt><dd><code>${esc(f.head)}</code></dd></dl>
<label class=vh for=rqn>${esc(t('Note', 'Not'))}</label>
<textarea id=rqn name=note rows=3 maxlength=2000 placeholder="${esc(t('What is this file, and which program made it? (optional)', 'Bu dosya nedir, hangi program üretti? (isteğe bağlı)'))}"></textarea>
<label class=ck><input type=checkbox name=attach ${!f.file ? 'disabled' : ''}> ${esc(
    big
      ? t('Also attach its first 7 MB and last 3 MB (the file is over 10 MB; headers and trailers are what identify a format, the middle is mostly data). They become public on GitHub: do not attach anything private.', 'İlk 7 MB’ını ve son 3 MB’ını da ekle (dosya 10 MB’tan büyük; formatı başlık ve son kısımlar tanıtır, ortası çoğunlukla veridir). GitHub’da herkese açık olur: özel bir şey eklemeyin.')
      : t('Also attach the file. It becomes public on GitHub: do not attach anything private.', 'Dosyayı da ekle. GitHub’da herkese açık olur: özel bir şey eklemeyin.'),
  )}</label>
<p id=rqs class=mu role=status></p>
<div class=pf><button type=button class=pb cw-action="report#close">${esc(t('Cancel', 'İptal'))}</button><button class="pb go2">${esc(t('Open the issue', 'Issue aç'))}</button></div>
</form>`;
  document.body.append(d);
  d.showModal();
}

export function close() {
  (document.getElementById('rq') as HTMLDialogElement | null)?.close();
}

export async function send({ element }: Context) {
  const form = element as HTMLFormElement;
  const status = form.querySelector('#rqs')!;
  const button = form.querySelector<HTMLButtonElement>('.go2')!;
  const f = await facts();
  const note = (form.elements.namedItem('note') as HTMLTextAreaElement).value;
  const attach = (form.elements.namedItem('attach') as HTMLInputElement).checked;
  const body = new FormData();
  for (const [k, v] of Object.entries({ ext: f.ext, guess: f.guess, size: String(f.size), head: f.head, note, lang: lang() })) body.set(k, v);
  if (attach && f.file) {
    const { blob, cut } = trimmed(f.file);
    body.set('file', blob, 'sample');
    if (cut) body.set('cut', cut);
  }
  button.disabled = true;
  status.textContent = t('Sending…', 'Gönderiliyor…');
  try {
    const res = await fetch(new URL('report', new URL(document.body.dataset.root ?? '/', location.href)), { method: 'POST', body });
    const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (res.status === 404 || res.status === 503 || res.status === 405) {
      // a link, not window.open: after the awaits a popup would be blocked
      status.innerHTML = `${esc(t('This server cannot file it for you. Continue on GitHub (attach the file there if you like):', 'Bu sunucu sizin yerinize açamıyor. GitHub’da devam edin (dosyayı orada ekleyebilirsiniz):'))} <a href="${esc(fallback(f, note))}" target=_blank rel=noopener>${esc(t('Open the issue form', 'Issue formunu aç'))}</a>`;
      return;
    }
    if (!res.ok || !out.url) throw new Error(out.error ?? String(res.status));
    status.innerHTML = `${esc(t('Thank you. The issue is open:', 'Teşekkürler. Issue açıldı:'))} <a href="${esc(out.url)}" target=_blank rel=noopener>${esc(out.url.replace('https://github.com/', ''))}</a>`;
  } catch (e) {
    status.textContent = t('Could not send: ', 'Gönderilemedi: ') + (e instanceof Error ? e.message : String(e));
    button.disabled = false;
  }
}
