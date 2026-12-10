import type { Context } from 'cyclewire';
import type { ChatCompletionMessageParam, MLCEngineInterface } from '@mlc-ai/web-llm';
import { esc, H2 } from '../../core/bytes';
import { translator } from '../../core/i18n';
import type { Lang } from '../../core/i18n';
import { kindLabel } from '../../core/model';
import { state } from './viewer';

// Small multilingual instruct model: about 1 GB to download, good enough Turkish and English.
const MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
const KEY = 'ai';

let engine: Promise<MLCEngineInterface> | null = null;
let busy = false;
/** The download in progress: its worker, and how to stop waiting for it. */
let job: { worker: Worker; cancel: () => void } | null = null;
/** The person hid the progress panel; updates keep going without showing it again. */
let quiet = false;

const $ = (id: string) => document.getElementById(id)!;
const lang = (): Lang => (document.documentElement.lang === 'tr' ? 'tr' : 'en');
const t = (en: string, tr: string) => translator(lang())(en, tr);

function say(html: string) {
  if (!document.getElementById('ans')) return;
  $('prog').hidden = true;
  $('ans').hidden = false;
  $('ant').innerHTML = html;
}

const gb = (mb: number, l: Lang) => (mb / 1024).toLocaleString(l, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Progress text from WebLLM, e.g. "Fetching param cache[3/27]: 150MB fetched. 12% completed, …". */
export function progressOf(p: { progress: number; text: string }, l: Lang) {
  const t = translator(l);
  const pct = Math.round(p.progress * 100);
  const mb = Number(/(\d+(?:\.\d+)?)MB fetched/.exec(p.text)?.[1]);
  if (!Number.isFinite(mb) || p.progress <= 0.01) return { pct, line: '' };
  const total = mb / p.progress;
  return {
    pct,
    line: t(`${gb(mb, l)} of ${gb(total, l)} GB · ${gb(total - mb, l)} GB left`, `${gb(mb, l)} / ${gb(total, l)} GB · ${gb(total - mb, l)} GB kaldı`),
  };
}

const pctText = (n: number) => (lang() === 'tr' ? `%${n}` : `${n}%`);

function progress(p: { progress: number; text: string }) {
  if (!document.getElementById('prog')) return; // a page without the dock; the download goes on
  const { pct, line } = progressOf(p, lang());
  const fetching = /fetch/i.test(p.text) && pct < 100;
  $('pst').textContent = fetching ? t('Downloading the model', 'Model indiriliyor') : t('Preparing the model on the GPU', 'Model GPU’ya hazırlanıyor');
  $("ppc").textContent = pctText(pct);
  $('pgb').textContent = line;
  ($('pbar') as HTMLProgressElement).value = p.progress;
  $("ago").querySelector(".off")!.textContent = pctText(pct);
  if (!quiet) {
    $('ans').hidden = true;
    $('prog').hidden = false;
  }
}

function reset() {
  job = null;
  quiet = false;
  if (!document.getElementById('ago')) return;
  const go = $('ago');
  go.removeAttribute('aria-busy');
  go.querySelector('.off')!.textContent = t('Enable AI', 'Yapay zekâyı aç');
  $('prog').hidden = true;
}

function load(): Promise<MLCEngineInterface> {
  return (engine ??= (async () => {
    if (!('gpu' in navigator)) throw new Error(t('This browser has no WebGPU. Try a recent Chrome, Edge or Safari.', 'Bu tarayıcıda WebGPU yok. Güncel Chrome, Edge ya da Safari deneyin.'));
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    $('ago').setAttribute('aria-busy', 'true');
    document.documentElement.dataset.ai = 'loading';
    const worker = new Worker(new URL('llm-worker.js', import.meta.url), { type: 'module' });
    const stopped = new Promise<never>((_, reject) => {
      job = { worker, cancel: () => reject(new DOMException('Cancelled', 'AbortError')) };
    });
    progress({ progress: 0, text: 'fetch' });
    const e = await Promise.race([CreateWebWorkerMLCEngine(worker, MODEL, { initProgressCallback: progress }), stopped]);
    reset();
    document.documentElement.dataset.ai = 'on';
    try {
      localStorage.setItem(KEY, 'on');
    } catch {
      // storage blocked: the model still works for this page
    }
    say(`<p class="mu">${esc(t('Ready. Pick a field and press Enter.', 'Hazır. Bir alan seçip Enter’a basın.'))}</p>`);
    return e;
  })().catch((err: unknown) => {
    engine = null;
    delete document.documentElement.dataset.ai;
    job?.worker.terminate();
    reset();
    if (!(err instanceof DOMException && err.name === 'AbortError')) say(`<p class="warn">${esc(err instanceof Error ? err.message : String(err))}</p>`);
    throw err;
  }));
}

/** Stops the download for good: the worker goes, and the box no longer starts it on focus. */
export function cancel() {
  if (!job) return;
  job.worker.terminate();
  job.cancel();
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage blocked
  }
}

/** Hides the progress panel; the download carries on and the button shows the percentage. */
export function minimise() {
  quiet = true;
  $('prog').hidden = true;
}

/** What the model sees: the format, the selected field and its neighbours. */
async function context(): Promise<string | null> {
  const s = await state();
  if (!s || s.sel < 0) return null;
  const tr = translator(lang());
  const f = s.m.fields[s.sel]!;
  const g = s.m.groups[f.gi]!;
  const bytes = [...s.b.subarray(f.o, f.o + Math.min(f.n, 32))].map((v) => H2[v]).join(' ');
  const near = s.m.fields.slice(Math.max(0, s.sel - 3), s.sel + 4).map((x) => (x === f ? `> ${x.name}` : `  ${x.name}`)).join('\n');
  return [
    `File format: ${s.m.fmt}`,
    `Region: ${g.name} (offset 0x${g.o.toString(16)}, ${g.n} bytes)`,
    `Selected field: ${f.name}`,
    `Kind: ${kindLabel(f.k, tr)}`,
    `Offset: 0x${f.o.toString(16)} (${f.o}), size: ${f.n} bytes`,
    `Bytes: ${bytes}${f.n > 32 ? ' …' : ''}`,
    `Decoded value: ${f.val}`,
    f.desc ? `Parser note: ${f.desc}` : '',
    `Neighbouring fields:\n${near}`,
  ].filter(Boolean).join('\n');
}

/** The conversation so far; each new field's facts go in with the question that first asks about it. */
const history: ChatCompletionMessageParam[] = [];
let lastCtx = '';
/** Bumped by a new conversation or page; an answer from an older one is dropped. */
let gen = 0;
/** Past exchanges kept for follow-ups; the small model has a 4k-token context. */
const KEEP = 3;

function bubble(cls: string, text: string, field = '') {
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text;
  if (field) {
    // each question names the field it was asked about, so the thread stays readable across fields
    const tag = document.createElement('span');
    tag.className = 'ft';
    tag.textContent = field;
    p.prepend(tag);
  }
  $('ant').append(p);
  return p;
}

async function ask() {
  if (busy) return;
  busy = true;
  try {
    await answer();
  } finally {
    busy = false;
  }
}

async function answer() {
  const mine = gen;
  if (!(await context())) return say(`<p class="mu">${esc(t('Open a file and select a field first.', 'Önce bir dosya açıp bir alan seçin.'))}</p>`);
  const e = await load();
  // read after the load: the selection, or the whole page, may have changed while the model downloaded
  const ctx = await context();
  if (mine !== gen || !ctx) return;
  const box = $('aq') as HTMLTextAreaElement;
  const typed = box.value.trim();
  const q = typed || t('Explain this field: what it is for and what its value means here.', 'Bu alanı açıkla: ne işe yarar ve buradaki değeri ne anlama gelir?');
  const fresh = ctx !== lastCtx;
  lastCtx = ctx;
  const turn: ChatCompletionMessageParam = { role: 'user', content: q };
  const messages: ChatCompletionMessageParam[] = [
    {
      role: 'system',
      // the facts go with every request, so follow-ups never lose them as old turns drop out
      content:
        'You explain binary file formats to developers. Use only the facts given about the selected field and what the format specification says; if unsure, say so. Answer follow-up questions in the context of the conversation. Be concise: at most 5 short sentences. ' +
        (lang() === 'tr' ? 'Always answer in Turkish.' : 'Always answer in English.') +
        `\n\nThe field selected now:\n${ctx}`,
    },
    ...history.slice(-KEEP * 2),
    turn,
  ];
  box.value = '';
  $('prog').hidden = true;
  $('ans').hidden = false;
  $('ans').classList.add('chat');
  const field = document.getElementById('ctx')?.textContent ?? '';
  bubble('q', typed || t('Explain this field', 'Bu alanı açıkla'), fresh || history.length === 0 ? field : '');
  const out = bubble('a', '');
  out.scrollIntoView({ block: 'nearest' });
  try {
    const chunks = await e.chat.completions.create({ messages, stream: true, temperature: 0.3, max_tokens: 400 });
    for await (const c of chunks) {
      if (mine !== gen) return; // cleared or another page: clear() already interrupted the engine
      out.textContent += c.choices[0]?.delta.content ?? '';
      $('ant').scrollTop = $('ant').scrollHeight;
    }
    if (mine === gen) history.push(turn, { role: 'assistant', content: out.textContent ?? '' });
  } catch (err) {
    out.textContent = err instanceof Error ? err.message : String(err);
    out.className = 'warn';
  }
}

/** Hides the dock to a round button, or brings it back; remembered for later visits. */
export function fold() {
  const root = document.documentElement;
  const folded = root.toggleAttribute('data-fold');
  try {
    if (folded) localStorage.setItem('fold', '1');
    else localStorage.removeItem('fold');
  } catch {
    // storage blocked
  }
  if (!folded) document.getElementById('aq')?.focus();
}

/** The field chip: brings the field the AI is talking about into view. */
export async function focus() {
  (await import('./viewer')).showSelected();
}

/** Starts a new conversation. */
export function clear() {
  gen++;
  history.length = 0;
  lastCtx = '';
  if (busy) void engine?.then((e) => e.interruptGenerate()).catch(() => {});
  if (!document.getElementById('ant')) return;
  $('ant').textContent = '';
  $('ans').hidden = true;
}

/** A page swapped in without a reload: new file, new conversation; a download in progress shows on the new dock. */
export function swapped() {
  clear();
  const go = document.getElementById('ago');
  if (job && go) {
    go.setAttribute('aria-busy', 'true');
    if (!quiet) $('prog').hidden = false;
  }
}

export function send() {
  if (job) {
    // while downloading, the button brings the hidden progress back
    quiet = false;
    $('prog').hidden = false;
    return;
  }
  void ask().catch(() => {});
}

export function keys({ event }: Context) {
  const e = event as KeyboardEvent;
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
}

/** Whether the model is loaded or on its way; pages then change without reloading, to keep it. */
export const active = () => engine !== null;

/** Someone who enabled the AI before gets it loading as soon as they reach for the box. */
export function warm() {
  void state().catch(() => {}); // loads the sample so the field chip fills in
  try {
    if (localStorage.getItem(KEY) === 'on') void load().catch(() => {});
  } catch {
    // storage blocked
  }
}

export const hide = () => {
  $('ans').hidden = true;
};

export async function copyMcp({ element }: Context) {
  try {
    await navigator.clipboard.writeText($('mcpc').textContent ?? '');
    element.textContent = t('Copied', 'Kopyalandı');
  } catch {
    element.textContent = t('Could not copy', 'Kopyalanamadı');
  }
}
