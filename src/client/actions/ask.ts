import type { Context } from 'cyclewire';
import { repeatCut } from '../repeat';
import { md } from '../md';
import type { ChatCompletionMessageParam, MLCEngineInterface } from '@mlc-ai/web-llm';
import { esc, H2 } from '../../core/bytes';
import { translator } from '../../core/i18n';
import type { Lang } from '../../core/i18n';
import { kindLabel } from '../../core/model';
import { state } from './viewer';
import { showModel } from '../modelinfo';

// Small multilingual instruct model: about 1 GB to download, good enough Turkish and English.
// Experts may pick another in the settings; keep in step with src/site/models.ts.
const MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';

/** The stored choice, if the page still offers it; an id dropped from the list falls back to the default. */
function modelNow() {
  try {
    const v = localStorage.getItem('model');
    if (!v) return MODEL;
    const sel = document.getElementById('amodel') as HTMLSelectElement | null;
    if (!sel || [...sel.options].some((o) => o.value === v)) return v;
    localStorage.removeItem('model');
  } catch {
    // storage blocked
  }
  return MODEL;
}

/** The worker running the loaded model, ended when another model is picked. */
let llm: Worker | null = null;
/** The model the current engine is for, set when its load starts. */
let loadedModel = '';
/** Bumped when a load is abandoned for another model: a stale load cleans up after itself. */
let loads = 0;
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
  if (engine) return engine;
  const gen = ++loads;
  const id = (loadedModel = modelNow());
  let worker: Worker | null = null;
  const abort = () => new DOMException('Cancelled', 'AbortError');
  return (engine = (async () => {
    if (!('gpu' in navigator)) throw new Error(t('This browser has no WebGPU. Try a recent Chrome, Edge or Safari.', 'Bu tarayıcıda WebGPU yok. Güncel Chrome, Edge ya da Safari deneyin.'));
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    if (gen !== loads) throw abort();
    $('ago').setAttribute('aria-busy', 'true');
    document.documentElement.dataset.ai = 'loading';
    const w = (worker = new Worker(new URL('llm-worker.js', import.meta.url), { type: 'module' }));
    const stopped = new Promise<never>((_, reject) => {
      job = { worker: w, cancel: () => reject(abort()) };
    });
    progress({ progress: 0, text: 'fetch' });
    const e = await Promise.race([CreateWebWorkerMLCEngine(w, id, { initProgressCallback: progress }), stopped]);
    if (gen !== loads) throw abort();
    llm = w;
    reset();
    document.documentElement.dataset.ai = 'on';
    document.documentElement.dataset.aimodel = id; // the settings mark it as the loaded model
    queueMicrotask(() => void autoSummary()); // a post summarises itself once the model is up
    try {
      localStorage.setItem(KEY, 'on');
    } catch {
      // storage blocked: the model still works for this page
    }
    say(`<p class="mu">${esc(t('Ready. Pick a field and press Enter.', 'Hazır. Bir alan seçip Enter’a basın.'))}</p>`);
    return e;
  })().catch((err: unknown) => {
    worker?.terminate();
    if (gen !== loads) throw err; // a newer load owns the page state now
    engine = null;
    delete document.documentElement.dataset.ai;
    delete document.documentElement.dataset.aimodel;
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
/** On a blog post the AI reads the article instead of a field. */
const article = () => document.querySelector<HTMLElement>('.post .prose');
/** About 2,000 tokens of article: the small models have a 4k context and need room to answer. */
const ARTICLE_MAX = 7000;

async function context(): Promise<string | null> {
  const a = article();
  if (a) {
    const title = document.querySelector('.post h1')?.textContent ?? '';
    return `Article title: ${title}\n\n${a.innerText.replace(/\n{3,}/g, '\n\n').slice(0, ARTICLE_MAX)}`;
  }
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

/** Answer lengths the person can pick: the instruction to the model and its token budget. */
export const LENGTHS = {
  short: { tokens: 300, say: 'Be concise: at most 5 short sentences.' },
  detailed: { tokens: 800, say: 'Answer in two or three short paragraphs: what the field is, how to read its value here, and what it affects.' },
  deep: { tokens: 1500, say: 'Answer in depth with short headed sections: purpose, how the bytes encode the value here, valid values and edge cases, how it relates to neighbouring fields, and a short example.' },
} as const;
type Length = keyof typeof LENGTHS;

/** Set when storage is blocked, so the choice still holds on this page. */
let chosen: Length | null = null;

function lengthNow(): Length {
  if (chosen) return chosen;
  try {
    const v = localStorage.getItem('alen');
    if (v && v in LENGTHS) return v as Length;
  } catch {
    // storage blocked
  }
  return 'detailed';
}

function bubble(cls: string, text: string, field = '') {
  // answers hold Markdown blocks (p, ul, pre), which a <p> cannot contain
  const p = document.createElement(cls === 'a' ? 'div' : 'p');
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

/** Each answer's text as the model wrote it, so the .md toggle can show it rendered or raw. */
const RAW = new WeakMap<Element, string>();
function mdOn() {
  try {
    return localStorage.getItem('amd') !== 'off';
  } catch {
    return true;
  }
}
function paint(el: Element, text: string) {
  RAW.set(el, text);
  el.classList.toggle('md', mdOn());
  if (mdOn()) el.innerHTML = md(text);
  else el.textContent = text;
}

/** The .md button: answers rendered as Markdown or shown as plain text. */
export function markdown({ element }: Context) {
  try {
    localStorage.setItem('amd', mdOn() ? 'off' : 'on');
  } catch {
    // storage blocked
  }
  element.setAttribute('aria-pressed', String(mdOn()));
  for (const a of document.querySelectorAll('#ant .a')) {
    const text = RAW.get(a);
    if (text !== undefined) paint(a, text);
  }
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
  const post = !!article();
  const q =
    typed ||
    (post
      ? t('Summarise this article: its main points and what a reader learns from it.', 'Bu yazıyı özetle: ana noktaları ve okurun ondan ne öğrendiği.')
      : t('Explain this field: what it is for and what its value means here.', 'Bu alanı açıkla: ne işe yarar ve buradaki değeri ne anlama gelir?'));
  const fresh = ctx !== lastCtx;
  lastCtx = ctx;
  const turn: ChatCompletionMessageParam = { role: 'user', content: q };
  const messages: ChatCompletionMessageParam[] = [
    {
      role: 'system',
      // the facts go with every request, so follow-ups never lose them as old turns drop out
      content: post
        ? 'You summarise and answer questions about the article below for developers. Use only what the article says; if it does not cover something, say so. ' +
          (lang() === 'tr' ? 'Always answer in Turkish.' : 'Always answer in English.') +
          `\n\n${ctx}`
        : 'You explain binary file formats to developers. Use only the facts given about the selected field and what the format specification says; if unsure, say so. Answer follow-up questions in the context of the conversation. ' +
          LENGTHS[lengthNow()].say +
          ' ' +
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
  const pane = $('ans');
  pane.scrollTop = pane.scrollHeight;
  let raw = '';
  try {
    // the penalties keep small models from looping; repeatCut stops one that loops anyway
    const chunks = await e.chat.completions.create({ messages, stream: true, temperature: 0.3, frequency_penalty: 0.4, presence_penalty: 0.2, max_tokens: LENGTHS[lengthNow()].tokens });
    for await (const c of chunks) {
      if (mine !== gen) return; // cleared or another page: clear() already interrupted the engine
      // follow the answer unless the reader scrolled up to read something earlier
      const atEnd = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 48;
      raw += c.choices[0]?.delta.content ?? '';
      const cut = repeatCut(raw);
      if (cut >= 0) {
        paint(out, raw.slice(0, cut).trimEnd());
        await e.interruptGenerate();
        break;
      }
      paint(out, raw);
      if (atEnd) pane.scrollTop = pane.scrollHeight;
    }
    if (mine === gen) history.push(turn, { role: 'assistant', content: RAW.get(out) ?? '' });
  } catch (err) {
    out.textContent = err instanceof Error ? err.message : String(err);
    out.className = 'warn';
  }
}

/** The answer-length choice; the radios start from the stored one when the popover opens. */
export function length({ event }: Context) {
  const v = (event?.target as HTMLInputElement | null)?.value;
  if (!v || !(v in LENGTHS)) return;
  try {
    localStorage.setItem('alen', v);
  } catch {
    // storage blocked: applies to this page only
  }
  chosen = v as Length;
}

/** Another model: stored, explained, and the loaded one let go so the next question loads it. */
export function model({ element }: Context) {
  const sel = element as HTMLSelectElement;
  const opt = sel.selectedOptions[0];
  if (!opt) return;
  try {
    if (sel.value === MODEL) localStorage.removeItem('model');
    else localStorage.setItem('model', sel.value);
  } catch {
    // storage blocked
  }
  showModel(sel);
  if (!engine || loadedModel === sel.value) return;
  loads++;
  const old = engine;
  const w = llm;
  engine = null;
  llm = null;
  loadedModel = '';
  delete document.documentElement.dataset.ai;
  delete document.documentElement.dataset.aimodel;
  const go = document.getElementById('ago');
  if (go) go.querySelector('.off')!.textContent = t('Enable AI', 'Yapay zekâyı aç');
  if (job) {
    job.worker.terminate();
    job.cancel();
  }
  reset();
  old
    .then((e) => e.unload())
    .catch(() => {})
    .finally(() => w?.terminate());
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
/** Posts already summarised on this page view; a follow-up question is the reader's to ask. */
let summarised = '';
/** On a blog post with the model loaded, writes the summary without being asked (once per post). */
async function autoSummary() {
  if (!article() || summarised === location.pathname || busy || document.documentElement.dataset.ai !== 'on') return;
  summarised = location.pathname;
  await ask();
}

/** The "Summarise" button on a post, and the page-load hook for people who turned the AI on before. */
export function summary() {
  if (document.documentElement.hasAttribute('data-fold')) fold(); // a folded dock opens for the answer
  if (document.documentElement.dataset.ai === 'on') {
    summarised = location.pathname;
    return void ask().catch(() => {});
  }
  void ask().catch(() => {}); // loads the model first, then answers
}

export function swapped() {
  clear();
  void autoSummary();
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
