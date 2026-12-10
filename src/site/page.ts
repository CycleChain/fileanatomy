import { esc } from '../core/bytes';
import { parse } from '../formats';
import { details, fieldList, hexView, legend, readout, ribbon, ruler } from '../view/render';
import { SAMPLES } from './samples';
import type { Sample } from './samples';

/** Full static page for one sample, rendered at build time; CycleWire activates it on use. */
export function page(sample: Sample, bytes: Uint8Array): string {
  const m = parse(bytes);
  const sel = Math.min(1, m.fields.length - 1);
  // relative links so the site works under any base path (custom domain or /fileanatomy/)
  const root = sample.path ? '../' : './';
  const nav = SAMPLES.map(
    (s) => `<a href="${root}${s.path}"${s.key === sample.key ? ' aria-current=page' : ''}>${s.label}</a>`,
  ).join('');
  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>File Anatomy · ${sample.label} dosya yapısı</title>
<meta name="description" content="${esc(`${sample.label} dosya formatı byte byte: her alanın ofseti, boyutu, değeri ve anlamı. Kendi dosyanızı açıp inceleyin.`)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${root}assets/style.css">
<script type="module" src="${root}assets/main.js"></script>
</head>
<body cw-on-dragover="viewer#drag" cw-on-dragleave="viewer#dragEnd" cw-on-drop="viewer#drop" cw-prevent="dragover drop">
<header class="band top">
  <div>
    <h1>File Anatomy</h1>
    <p class="lede">Her byte bir alana ait. Alanın üstüne gelin ya da tıklayın: ofset, boyut, çözülmüş değer ve spesifikasyondaki anlamı görünür.</p>
  </div>
  <nav class="sw" aria-label="Örnek dosyalar">
    ${nav}
    <label>Dosya aç<input type="file" id="fi" cw-action="viewer#open"></label>
  </nav>
</header>
<section class="band" style="padding-top:4px">
  <div class="rib" id="rib" aria-label="Dosya yapısı" cw-action="viewer#pick">${ribbon(m, sel)}</div>
  <div class="ruler" id="ruler">${ruler(bytes.length)}</div>
  <div class="leg">${legend()}</div>
  <p class="read" id="read">${readout(m, sample.file, bytes.length, sample.note)}</p>
</section>
<main class="band" style="padding-top:0" id="viewer" data-src="${root}samples/${sample.file}" data-name="${esc(sample.file)}">
  <div class="pn hex" id="hex" tabindex="0" aria-label="Hex görünümü; ok tuşları alanlar arasında gezer"
    cw-action="viewer#pick" cw-on-pointerover="viewer#hover" cw-on-pointerout="viewer#out" cw-on-keydown="viewer#keys">${hexView(m, bytes, 0, 16, sel)}</div>
  <div class="side">
    <div class="pn det" id="det" aria-live="polite">${details(m, bytes, sel)}</div>
    <div class="pn lst" id="lst"><table><tbody id="tb" cw-action="viewer#pick" cw-on-keydown="viewer#keys">${fieldList(m, sel)}</tbody></table></div>
  </div>
</main>
</body>
</html>
`;
}
