// Writes a runbook as one HTML file that works without the app: the style and the pictures are inside it.
// The PDF is this same page, printed by the browser. The browser keeps the links.
import { esc } from '../html.js';

const STYLE = `
:root { --ink: #172033; --quiet: #52607a; --line: #d9e0ea; --band: #f3f6fa; --navy: #12305c; --link: #0f5cc0; --warn: #8a4b00; --warn-band: #fff6e6; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: #eef2f7; color: var(--ink); font: 16px/1.55 'Segoe UI', Calibri, Arial, sans-serif; }
main { max-width: 1040px; margin: 32px auto; padding: 48px 56px; background: #fff; border: 1px solid var(--line); border-radius: 8px; }
h1, h2, h3, h4, p, dl, dd, ul, ol { margin: 0; }
h1, h2, h3, h4 { color: var(--navy); line-height: 1.3; }
h1 { font-size: 30px; }
h2 { font-size: 22px; }
h3 { font-size: 18px; margin-top: 28px; }
h4 { font-size: 16px; color: var(--ink); }
a { color: var(--link); text-underline-offset: 2px; }
.quiet { color: var(--quiet); }
.overview { margin-top: 12px; white-space: pre-line; }
.facts { width: 100%; margin-top: 24px; }
.facts th { width: 210px; }
.contents { margin-top: 32px; padding: 20px 24px 24px; background: var(--band); border-radius: 8px; }
.contents > div { columns: 2; column-gap: 32px; }
.contents h3 { margin: 0; padding-top: 14px; font-size: 15px; color: var(--quiet); }
.group { break-inside: avoid; }
.contents ul { list-style: none; padding: 0; }
.contents li { margin-top: 4px; }
.contents .changes { padding-left: 20px; font-size: 15px; }
section { margin-top: 32px; padding-top: 24px; border-top: 2px solid var(--navy); }
section > * + * { margin-top: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { padding: 8px 12px; border: 1px solid var(--line); text-align: left; vertical-align: top; overflow-wrap: anywhere; white-space: pre-line; }
th { background: var(--band); font-weight: 600; overflow-wrap: normal; }
.step { padding-top: 16px; }
.step + .step { border-top: 1px solid var(--line); }
.step dl { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 8px 16px; margin-top: 8px; }
.step dt { padding-top: 3px; font: 13px/1.5 Bahnschrift, 'Segoe UI', Arial, sans-serif; color: var(--quiet); }
.step .result { justify-self: start; padding: 4px 12px; border-left: 4px solid var(--quiet); border-radius: 4px; background: var(--band); }
.step .good { border-color: #1d6b35; background: #e6f5ea; color: #1d6b35; }
.step .bad { border-color: #b3201a; background: #fdeeed; color: #b3201a; }
.step .result.warn { border-color: var(--warn); background: var(--warn-band); color: var(--warn); }
.step dd { overflow-wrap: anywhere; }
.step dd > * + * { margin-top: 8px; }
.step .before { padding: 8px 12px; background: var(--warn-band); border-radius: 6px; }
.step dt.warn { padding-top: 8px; color: var(--warn); }
code, pre { font-family: Consolas, 'Courier New', monospace; font-size: 14px; }
code { padding: 1px 4px; background: var(--band); border-radius: 4px; }
pre { margin: 0; padding: 10px 12px; background: var(--band); border: 1px solid var(--line); border-radius: 6px; white-space: pre-wrap; }
pre code { padding: 0; background: none; }
img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); }
figure { margin: 12px 0 0; }
.ph-need, .ph { color: var(--warn); font-weight: 600; }
.top { font-size: 14px; }
.top .record { margin-left: 20px; font-weight: 600; }
.come-back { margin-top: 20px; padding: 14px 18px; border-left: 4px solid var(--link); border-radius: 6px; background: #e8f1fd; }
.come-back b { color: var(--navy); }
.come-back .go { display: inline-block; margin-top: 8px; padding: 7px 16px; border-radius: 6px; background: var(--link); color: #fff; font-weight: 600; text-decoration: none; }
.come-back .address { margin-left: 12px; font-size: 13px; color: var(--quiet); overflow-wrap: anywhere; }
.boxes { color: var(--quiet); }
.step .boxes > * + * { margin-top: 0; }
.boxes span { display: inline-block; margin-right: 18px; }
.boxes i { display: inline-block; width: 13px; height: 13px; margin-right: 6px; border: 1.5px solid var(--quiet); border-radius: 3px; vertical-align: -2px; }
@media print {
  @page { margin: 16mm 14mm; }
  body { background: none; font-size: 10.5pt; }
  main { max-width: none; margin: 0; padding: 0; border: 0; }
  table { font-size: 9.5pt; }
  code, pre { font-size: 9pt; }
  h2, h3, h4 { break-after: avoid; }
  .step, .contents, tr, img, pre { break-inside: avoid; }
  .top { break-before: avoid; }
  .contents + section { break-before: page; border-top: 0; margin-top: 0; }
  .facts { margin-top: 14px; }
  .facts th, .facts td { padding: 4px 10px; }
  .contents { margin-top: 18px; padding: 12px 18px 14px; font-size: 9.5pt; }
  .contents h3 { padding-top: 9px; font-size: 9.5pt; }
  .contents li { margin-top: 2px; }
  .contents .changes { font-size: 9pt; }
  .come-back { margin-top: 14px; padding: 8px 14px; break-inside: avoid; }
  .come-back .go { margin-top: 4px; padding: 3px 12px; }
  .come-back .address { font-size: 8.5pt; }
  * { print-color-adjust: exact; }
}
`;

const cell = (value) => {
  if (Array.isArray(value)) return value.map(cell).join(', ');
  return value?.href
    ? `<a href="${esc(value.href)}"${value.href.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${esc(value.text)}</a>`
    : esc(value);
};
/** In the contents: is this change needed, and where are its steps. */
const changeList = (changes) =>
  changes
    ? `<ul class="changes">${changes.map(([label, answer, where]) => `<li>${esc(label)}: <b>${answer}</b>${where.length ? `, go to ${cell(where)}` : ''}</li>`).join('')}</ul>`
    : '';
const row = (tag, cells) => `<tr>${cells.map((c) => `<${tag}>${cell(c)}</${tag}>`).join('')}</tr>`;

/** pictures: Map of id -> { data, type }. forPrint adds the script that opens the print window. */
export function toHtmlFile(outline, pictures, { forPrint = false } = {}) {
  const image = (id, alt) => {
    const p = pictures.get(id);
    return p ? `<img src="data:${esc(p.type)};base64,${p.data.toString('base64')}" alt="${esc(alt)}">` : '';
  };
  const withPictures = (html) =>
    html.replace(/<img[^>]*\/api\/assets\/([0-9a-f]{40})[^>]*>/g, (_, id) => image(id, 'Screenshot for this step'));

  // For a printed copy: boxes to tick with a pen. On the screen: a link to the same step in the app.
  const boxes = (s) =>
    s.recordAt
      ? `<dt>Result</dt><dd class="boxes">${['Done', 'Failed', 'Skipped'].map((x) => `<span><i></i>${x}</span>`).join('')}<a href="${esc(s.recordAt)}" target="_blank" rel="noopener noreferrer">Record it in the app</a></dd>`
      : '';
  const comeBack = (b) => `<div class="come-back"><p><b>${esc(b.title)}</b></p><p>${esc(b.text)}</p>
<a class="go" href="${esc(b.href)}" target="_blank" rel="noopener noreferrer">${esc(b.label)}</a><span class="address">${esc(b.href)}</span></div>`;

  const step = (s) => `<div class="step" id="${s.id}">
<h4>${s.number} ${esc(s.title)}</h4>
${s.parts.length || s.result || s.recordAt ? '<dl>' : ''}${s.parts
    .map(([label, html]) => {
      const first = label === 'Before you start';
      return `<dt${first ? ' class="warn"' : ''}>${label}</dt><dd${first ? ' class="before"' : ''}>${withPictures(html)}</dd>`;
    })
    .join(
      '\n',
    )}${s.result ? `<dt>Result</dt><dd class="result ${s.result.kind}"><b>${esc(s.result.text)}</b>${s.result.comment ? `<br>${esc(s.result.comment)}` : ''}</dd>` : boxes(s)}${s.parts.length || s.result || s.recordAt ? '</dl>' : ''}
${s.pictures.map((p) => `<figure>${image(p.id, p.caption)}<figcaption class="quiet">${esc(p.caption)}</figcaption></figure>`).join('')}
</div>`;

  const block = (b) => {
    if (b.type === 'step') return step(b);
    if (b.type === 'comeBack') return comeBack(b);
    if (b.type === 'heading') return `<h3>${esc(b.text)}</h3>`;
    if (b.type === 'table')
      return `<table><thead>${row('th', b.columns)}</thead><tbody>${b.rows.map((r) => row('td', r)).join('\n')}</tbody></table>`;
    return `<p>${esc(b.text)}</p>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${outline.number} ${outline.title}`)}</title>
<style>${STYLE}</style>
${forPrint ? '<script src="/print.js"></script>' : ''}
</head>
<body>
<main id="top">
<p class="quiet">Deployment runbook ${esc(outline.number)}</p>
<h1>${esc(outline.title)}</h1>
${outline.overview ? `<p class="overview">${esc(outline.overview)}</p>` : ''}
<table class="facts"><tbody>${outline.facts.map(([label, value]) => `<tr><th scope="row">${esc(label)}</th><td>${cell(value)}</td></tr>`).join('\n')}</tbody></table>
${outline.start ? comeBack(outline.start) : ''}
<nav class="contents" id="contents" aria-label="Contents">
<h2>Contents</h2>
<div>
${outline.groups
  .map(
    (g) => `<div class="group"><h3>${esc(g.label)}</h3>
<ul>${g.sections.map((s) => `<li><a href="#${s.id}">${s.number}. ${esc(s.title)}</a>${changeList(s.changes)}</li>`).join('\n')}</ul></div>`,
  )
  .join('\n')}
</div>
</nav>
${outline.groups
  .flatMap((g) => g.sections)
  .map(
    (s) => `<section id="${s.id}">
<h2>${s.number}. ${esc(s.title)}</h2>
${s.about ? `<p class="quiet">${esc(s.about)}</p>` : ''}
${s.blocks.map(block).join('\n')}
<p class="top"><a href="#top">Back to top</a>${s.recordAt ? `<a class="record" href="${esc(s.recordAt)}" target="_blank" rel="noopener noreferrer">Finished? Record part ${s.number} in Orion Runbook</a>` : ''}</p>
</section>`,
  )
  .join('\n')}
</main>
</body>
</html>
`;
}
