// Format requests: a person who opens a file no parser knows can file an issue on the repository,
// optionally with the file itself, which is committed to a separate branch and linked from the issue.

export const REPORT_MAX_FILE = 10 * 1024 * 1024;
const NOTE_MAX = 2000;

export interface ReportEnv {
  token?: string;
  repo: string; // owner/name
  branch: string; // where attached samples go
  fetch?: typeof fetch;
}

export interface ReportInput {
  ext: string;
  guess: string;
  size: number;
  head: string; // first bytes, hex
  note: string;
  lang: string;
  file: File | null;
  /** Byte ranges of the original the attached file holds, when it was trimmed: "0-7340031,…". */
  cut: string;
}

/** Reads and checks the form a page sends; returns an error message for anything off. */
export function readReport(form: FormData): ReportInput | string {
  const str = (k: string, max: number) => String(form.get(k) ?? '').slice(0, max);
  const file = form.get('file');
  const size = Number(form.get('size'));
  const head = str('head', 200);
  if (!Number.isSafeInteger(size) || size < 0) return 'Bad size';
  if (!/^[0-9a-f ]*$/i.test(head)) return 'Bad header bytes';
  if (file !== null && !(file instanceof File)) return 'Bad file';
  if (file && file.size > REPORT_MAX_FILE) return 'The file is larger than 10 MB';
  const cut = str('cut', 80);
  if (cut && !/^\d+-\d+(,\d+-\d+)*$/.test(cut)) return 'Bad ranges';
  return {
    ext: str('ext', 16).replace(/[^a-z0-9]/gi, '').toLowerCase(),
    guess: str('guess', 60).replace(/[^\w .+\-/()]/g, ' '),
    size,
    head,
    note: str('note', NOTE_MAX),
    lang: str('lang', 5) === 'tr' ? 'tr' : 'en',
    file: file && file.size ? file : null,
    cut,
  };
}

/** Text from the reporter, inert in Markdown: inside a code block, mentions and #refs notify no one. */
const inert = (s: string) => '```text\n' + s.replace(/`/g, 'ˋ') + '\n```';

/** Markdown for the issue. */
export function issueBody(r: ReportInput, sample: string | null) {
  const quote = r.note.trim() ? inert(r.note.trim()) : '_No note._';
  return [
    'A file opened on fileanatomy.com had no parser.',
    '',
    `| | |`,
    `|---|---|`,
    `| Extension | ${r.ext ? '`.' + r.ext + '`' : 'none'} |`,
    `| Detected as | ${r.guess ? '`' + r.guess.replace(/[`|]/g, ' ') + '`' : 'unknown'} |`,
    `| Size | ${r.size.toLocaleString('en-US')} bytes |`,
    `| First bytes | \`${r.head || '—'}\` |`,
    `| Page language | ${r.lang} |`,
    `| Sample file | ${sample ?? 'not attached'} |`,
    ...(sample && r.cut ? [`| Sample holds | bytes ${r.cut.replace(/,/g, ' and ')} of the original (trimmed) |`] : []),
    '',
    '**Note from the reporter**',
    '',
    quote,
  ].join('\n');
}

async function gh(env: ReportEnv, path: string, init: RequestInit = {}) {
  const res = await (env.fetch ?? fetch)(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'fileanatomy-report',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

/** Makes sure the samples branch exists, branching it from the default branch once. */
async function ensureBranch(env: ReportEnv) {
  const got = await gh(env, `/repos/${env.repo}/git/ref/heads/${env.branch}`);
  if (got.ok) return;
  const repo = await gh(env, `/repos/${env.repo}`);
  const base = await gh(env, `/repos/${env.repo}/git/ref/heads/${repo.data.default_branch}`);
  const sha = (base.data.object as { sha?: string } | undefined)?.sha;
  if (!sha) throw new Error('Could not read the default branch');
  const made = await gh(env, `/repos/${env.repo}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${env.branch}`, sha }) });
  if (!made.ok && made.status !== 422) throw new Error('Could not create the samples branch');
}

/** Commits the sample under samples/<hash>/ and returns its URL on GitHub. */
async function upload(env: ReportEnv, file: File, ext: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = new Bun.CryptoHasher('sha256').update(bytes).digest('hex').slice(0, 16);
  const path = `samples/${hash}/sample${ext ? '.' + ext : ''}`;
  await ensureBranch(env);
  const put = await gh(env, `/repos/${env.repo}/contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({ message: `Add format sample ${hash}`, content: Buffer.from(bytes).toString('base64'), branch: env.branch }),
  });
  // 422: the same file was sent before; link the existing copy
  if (!put.ok && put.status !== 422) throw new Error('Could not upload the file');
  return `https://github.com/${env.repo}/blob/${env.branch}/${path}`;
}

/** Files the issue; returns its URL. */
export async function fileReport(env: ReportEnv, r: ReportInput) {
  if (!env.token) throw new Error('Reports are not configured on this server');
  const sample = r.file ? await upload(env, r.file, r.ext) : null;
  const title = `Format request: ${r.ext ? '.' + r.ext : 'file without extension'}${r.guess && r.guess !== '?' ? ` (${r.guess})` : ''}`;
  const res = await gh(env, `/repos/${env.repo}/issues`, {
    method: 'POST',
    body: JSON.stringify({ title, body: issueBody(r, sample), labels: ['format-request'] }),
  });
  if (!res.ok) throw new Error(`GitHub refused the issue (${res.status})`);
  return String(res.data.html_url);
}
