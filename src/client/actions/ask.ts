import type { Context } from 'cyclewire';
import type { ChatCompletionMessageParam, MLCEngineInterface } from '@mlc-ai/web-llm';
import { esc, H2 } from '../../core/bytes';
import { translator } from '../../core/i18n';
import { kindLabel } from '../../core/model';
import { state } from './viewer';

// Small multilingual instruct model: about 1 GB to download, good enough Turkish and English.
const MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
const KEY = 'ai';

let engine: Promise<MLCEngineInterface> | null = null;
let busy = false;

const $ = (id: string) => document.getElementById(id)!;
const lang = () => (document.documentElement.lang === 'tr' ? 'tr' : 'en');
const t = (en: string, tr: string) => translator(lang())(en, tr);

function say(html: string) {
  $('ans').hidden = false;
  $('ant').innerHTML = html;
}

function load(): Promise<MLCEngineInterface> {
  return (engine ??= (async () => {
    if (!('gpu' in navigator)) throw new Error(t('This browser has no WebGPU. Try a recent Chrome, Edge or Safari.', 'Bu tarayıcıda WebGPU yok. Güncel Chrome, Edge ya da Safari deneyin.'));
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    const go = $('ago');
    go.setAttribute('aria-busy', 'true');
    const e = await CreateWebWorkerMLCEngine(new Worker(new URL('llm-worker.js', import.meta.url), { type: 'module' }), MODEL, {
      initProgressCallback: (p) => {
        say(`<p class="mu">${esc(t('Loading the model', 'Model yükleniyor'))}… ${Math.round(p.progress * 100)}%</p><progress max="1" value="${p.progress}"></progress>`);
      },
    });
    go.removeAttribute('aria-busy');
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
    $('ago').removeAttribute('aria-busy');
    say(`<p class="warn">${esc(err instanceof Error ? err.message : String(err))}</p>`);
    throw err;
  }));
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

async function ask() {
  if (busy) return;
  const ctx = await context();
  if (!ctx) return say(`<p class="mu">${esc(t('Open a file and select a field first.', 'Önce bir dosya açıp bir alan seçin.'))}</p>`);
  const e = await load();
  const box = $('aq') as HTMLTextAreaElement;
  const q = box.value.trim() || t('Explain this field: what it is for and what its value means here.', 'Bu alanı açıkla: ne işe yarar ve buradaki değeri ne anlama gelir?');
  const messages: ChatCompletionMessageParam[] = [
    {
      role: 'system',
      content:
        'You explain binary file formats to developers. Use only the facts given about the selected field and what the format specification says; if unsure, say so. Be concise: at most 5 short sentences. ' +
        (lang() === 'tr' ? 'Always answer in Turkish.' : 'Always answer in English.'),
    },
    { role: 'user', content: `${ctx}\n\nQuestion: ${q}` },
  ];
  busy = true;
  box.value = '';
  const out = document.createElement('p');
  say('');
  $('ant').append(out);
  try {
    const chunks = await e.chat.completions.create({ messages, stream: true, temperature: 0.3, max_tokens: 400 });
    for await (const c of chunks) out.textContent += c.choices[0]?.delta.content ?? '';
  } catch (err) {
    out.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    busy = false;
  }
}

export const send = () => void ask().catch(() => {});

export function keys({ event }: Context) {
  const e = event as KeyboardEvent;
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
}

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
