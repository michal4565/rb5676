// Writes a runbook as a Word document: the same content and order as the HTML file, with working links.
import {
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  Packer,
  PageNumber,
  Paragraph,
  SectionType,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { dom, unesc } from '../html.js';

const PAGE_WIDTH = 9700; // in twentieths of a point
const LABEL_WIDTH = 1500; // the column with "Where", "Do", "Expected"
const NAVY = '12305C';
const BAND = 'F3F6FA';
const LINK = { color: '0F5CC0', underline: {} };
const MONO = { font: 'Consolas', size: 19 };
const LABEL = { font: 'Bahnschrift', size: 18, color: '52607A' }; // smaller and quieter than the text of the step
const RESULT = {
  good: { ink: '1D6B35', band: 'E6F5EA' },
  bad: { ink: 'B3201A', band: 'FDEEED' },
  warn: { ink: '8A4B00', band: 'FFF6E6' },
  open: { ink: '52607A', band: BAND },
};
const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'D9E0EA' };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const allSides = (line) => ({ top: line, bottom: line, left: line, right: line });
const fill = (color) => ({ type: ShadingType.CLEAR, fill: color });

const runs = (text, style = {}) =>
  String(text ?? '')
    .split('\n')
    .map((line, i) => new TextRun({ text: line, break: i ? 1 : 0, ...style }));
const link = (href, children) =>
  href.startsWith('#')
    ? new InternalHyperlink({ anchor: href.slice(1), children })
    : new ExternalHyperlink({ link: href, children });
const para = (children, rest = {}) => new Paragraph({ children, spacing: { after: 80 }, ...rest });
const cellRuns = (value, style) => {
  if (Array.isArray(value)) return value.flatMap((v, i) => [...(i ? runs(', ', style) : []), ...cellRuns(v, style)]);
  return value?.href ? [link(value.href, runs(value.text, { ...style, ...LINK }))] : runs(value, style);
};
/** A heading that links can jump to. */
const title = (text, level, id, pageBreakBefore = false) =>
  new Paragraph({
    heading: level,
    pageBreakBefore,
    keepNext: true,
    spacing: { before: 260, after: 100 },
    children: id ? [new Bookmark({ id, children: runs(text) })] : runs(text),
  });

/** Width and height of a PNG, JPG or GIF, read from the start of the file. */
export function pictureSize(b, type) {
  if (type === 'image/png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (type === 'image/gif') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (type !== 'image/jpeg' && type !== 'image/jpg') return null;
  let at = 2;
  while (at + 9 < b.length && b[at] === 0xff) {
    const marker = b[at + 1];
    const holdsSize = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (holdsSize) return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
    at += 2 + b.readUInt16BE(at + 2);
  }
  return null;
}

const MAX_WIDTH = 520;
const MAX_HEIGHT = 600;
function picture(file) {
  const size = file && pictureSize(file.data, file.type);
  if (!size?.width || !size.height) return para(runs('(A picture is here in the app.)'));
  const scale = Math.min(1, MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
  return para([
    new ImageRun({
      type: file.type.replace('image/', '').replace('jpeg', 'jpg'),
      data: file.data,
      transformation: { width: Math.round(size.width * scale), height: Math.round(size.height * scale) },
    }),
  ]);
}

// Columns that need more or less room than the others.
const WIDTHS = {
  Order: 0.6,
  Variable: 2,
  Restart: 0.8,
  Needed: 0.8,
  Version: 0.8,
  Integrity: 3,
  For: 2.5,
  Name: 1.6,
  'What it is': 3.5,
  Update: 2,
  Comment: 1.6,
};
function table(columns, rows) {
  const parts = columns.map((c) => WIDTHS[c] || 1.2);
  const total = parts.reduce((a, b) => a + b, 0);
  const widths = parts.map((p) => Math.round((p / total) * PAGE_WIDTH));
  const row = (cells, isHeader) =>
    new TableRow({
      tableHeader: isHeader,
      cantSplit: true,
      children: cells.map((value, i) => cell(widths[i], value, isHeader)),
    });
  return grid(widths, [row(columns, true), ...rows.map((r) => row(r, false))]);
}
const grid = (widths, rows, line = LINE) =>
  new Table({
    borders: { ...allSides(line), insideHorizontal: line, insideVertical: line },
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    rows,
  });
const cell = (width, value, isHeader) =>
  new TableCell({
    width: { size: width, type: WidthType.DXA },
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    borders: allSides(LINE),
    shading: isHeader ? fill(BAND) : undefined,
    children: [para(cellRuns(value, { size: 19, bold: isHeader }), { spacing: { after: 0 } })],
  });

/** Turns the HTML of a step into Word paragraphs: text, lists, commands, tables and pictures. */
function fromHtml(html, pictures, keepNext) {
  const out = [];
  let line = []; // the words of the paragraph that is being read
  const finish = (rest) => {
    if (line.length) out.push(para(line, { keepNext, ...rest }));
    line = [];
  };
  const inline = (node, style) => {
    if (node.nodeType === 3) {
      const words = unesc(node.rawText).replace(/\s+/g, ' ');
      if (words.trim() || (words && line.length)) line.push(new TextRun({ text: words, ...style }));
      return;
    }
    const tag = node.rawTagName?.toLowerCase();
    if (tag === 'br') return void line.push(new TextRun({ break: 1 }));
    if (tag === 'a' && node.getAttribute('href')) {
      const text = [new TextRun({ text: unesc(node.textContent), ...style, ...LINK })];
      return void line.push(link(unesc(node.getAttribute('href')), text));
    }
    if (tag === 'img' || BLOCKS.has(tag)) return void block(node, style);
    const next = { ...style };
    if (['strong', 'b', 'th'].includes(tag)) next.bold = true;
    if (['em', 'i'].includes(tag)) next.italics = true;
    if (tag === 'code') Object.assign(next, MONO, { shading: fill(BAND) });
    if (/^ph(-need)?$/.test(node.getAttribute?.('class') || '')) Object.assign(next, { bold: true, color: '8A4B00' });
    for (const child of node.childNodes) inline(child, next);
  };
  const block = (node, style) => {
    const tag = node.rawTagName.toLowerCase();
    finish();
    if (tag === 'img') {
      const id = /\/api\/assets\/([0-9a-f]{40})/.exec(node.getAttribute('src') || '')?.[1];
      out.push(picture(pictures.get(id)));
    } else if (tag === 'pre') {
      const text = unesc(node.innerHTML.replace(/<br[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/\n$/, '');
      out.push(para(runs(text, MONO), { keepNext, shading: fill(BAND), spacing: { before: 40, after: 100 } }));
    } else if (tag === 'ul' || tag === 'ol') {
      const items = node.childNodes.filter((n) => n.rawTagName?.toLowerCase() === 'li');
      const first = Number(node.getAttribute('start')) || 1;
      items.forEach((item, i) => {
        line.push(new TextRun({ text: tag === 'ol' ? `${first + i}.  ` : '•  ' }));
        for (const child of item.childNodes) {
          if (child.rawTagName?.toLowerCase() === 'p') for (const part of child.childNodes) inline(part, style);
          else inline(child, style);
        }
        finish({ indent: { left: 360, hanging: 280 } });
      });
    } else if (tag === 'tr') {
      node.childNodes
        .filter((n) => n.rawTagName)
        .forEach((c, i) => {
          if (i) line.push(new TextRun({ text: '  |  ' }));
          const bold = c.rawTagName.toLowerCase() === 'th' ? { bold: true } : {};
          line.push(new TextRun({ text: unesc(c.textContent).replace(/\s+/g, ' ').trim(), ...style, ...bold }));
        });
      finish();
    } else {
      const bold = /^h\d$/.test(tag) ? { bold: true } : {};
      for (const child of node.childNodes) inline(child, { ...style, ...bold });
      finish();
    }
  };
  for (const node of dom(html).childNodes) inline(node, {});
  finish();
  return out;
}
const BLOCKS = new Set('p div h1 h2 h3 h4 h5 h6 ul ol li pre table thead tbody tr blockquote hr'.split(' '));

/** One step: the title, then one row for each part, with its label on the left. */
function step(s, pictures) {
  const row = (label, children, isLast, color) =>
    new TableRow({
      children: [
        [LABEL_WIDTH, para(runs(label, LABEL), { keepNext: !isLast })],
        [PAGE_WIDTH - LABEL_WIDTH, ...children],
      ].map(
        ([width, ...content], i) =>
          new TableCell({
            width: { size: width, type: WidthType.DXA },
            margins: { top: 30, bottom: 30, left: i ? 100 : 0, right: 60 },
            borders: allSides(NONE),
            shading: color && i ? fill(color) : undefined,
            children: content,
          }),
      ),
    });
  // A step stays on one page when it fits: every part is kept together with the next one.
  const rows = s.parts.map(([label, html], i) => {
    const isLast = i === s.parts.length - 1 && !s.result && !s.recordAt;
    const content = fromHtml(html, pictures, !isLast);
    return row(label, content.length ? content : [para([])], isLast, label === 'Before you start' && 'FFF6E6');
  });
  if (s.result) {
    const { ink, band } = RESULT[s.result.kind];
    const text = [para(runs(s.result.text, { bold: true, color: ink }))];
    if (s.result.comment) text.push(para(runs(s.result.comment)));
    rows.push(row('Result', text, true, band));
  }
  // For a printed copy: boxes to tick with a pen. On the screen: a link to the same step in the app.
  if (!s.result && s.recordAt)
    rows.push(
      row(
        'Result',
        [
          para([
            ...runs('\u2610 Done      \u2610 Failed      \u2610 Skipped      ', { color: '52607A' }),
            link(s.recordAt, runs('Record it in the app', { ...LINK, size: 19 })),
          ]),
        ],
        true,
      ),
    );
  return [
    title(`${s.number}  ${s.title}`, HeadingLevel.HEADING_3, s.id),
    ...(rows.length ? [grid([LABEL_WIDTH, PAGE_WIDTH - LABEL_WIDTH], rows, NONE)] : []),
    ...s.pictures.flatMap((p) => [picture(pictures.get(p.id)), para(runs(p.caption, { size: 18 }))]),
  ];
}

/** The coloured box that asks the reader to record the results. The address is written out for a printed copy. */
const comeBack = (b) => {
  const inside = { shading: fill('E8F1FD'), indent: { left: 120, right: 120 }, keepNext: true };
  return [
    para(runs(b.title, { bold: true, color: NAVY }), { ...inside, spacing: { before: 160, after: 0 } }),
    para(runs(b.text), { ...inside, spacing: { after: 0 } }),
    para(
      [link(b.href, runs(b.label, { ...LINK, bold: true })), ...runs(`   ${b.href}`, { size: 16, color: '52607A' })],
      {
        ...inside,
        keepNext: false,
        spacing: { after: 120 },
      },
    ),
  ];
};

function block(b, pictures) {
  if (b.type === 'comeBack') return comeBack(b);
  if (b.type === 'step') return step(b, pictures);
  if (b.type === 'heading') return [title(b.text, HeadingLevel.HEADING_2)];
  if (b.type === 'table') return [table(b.columns, b.rows), para([])];
  return [para(runs(b.text))];
}

const section = (s, pictures) => [
  title(`${s.number}. ${s.title}`, HeadingLevel.HEADING_1, s.id, s.number === 1), // page 1 is for the contents
  ...(s.about ? [para(runs(s.about, { color: '52607A' }))] : []),
  ...s.blocks.flatMap((b) => block(b, pictures)),
  para(
    [
      link('#top', runs('Back to top', LINK)),
      ...(s.recordAt
        ? [
            ...runs('        '),
            link(s.recordAt, runs(`Finished? Record part ${s.number} in Orion Runbook`, { ...LINK, bold: true })),
          ]
        : []),
    ],
    { spacing: { before: 160, after: 240 } },
  ),
];

/** pictures: Map of id -> { data, type }. */
export async function toWord(outline, pictures) {
  const factWidths = [2600, PAGE_WIDTH - 2600];
  const facts = outline.facts.map(
    ([label, value]) =>
      new TableRow({
        cantSplit: true,
        children: [cell(factWidths[0], label, true), cell(factWidths[1], value, false)],
      }),
  );
  const contents = outline.groups.flatMap((g) => [
    para(runs(g.label, { bold: true, color: '52607A' }), { keepNext: true, spacing: { before: 90, after: 20 } }),
    ...g.sections.flatMap((s) => [
      para([link(`#${s.id}`, runs(`${s.number}. ${s.title}`, LINK))], {
        indent: { left: 280 },
        spacing: { after: 6 },
      }),
      // Is this change needed, and where are its steps.
      ...(s.changes || []).map(([label, answer, where]) =>
        para(
          [
            ...runs(`${label}: `),
            ...runs(answer, { bold: true }),
            ...(where.length ? [...runs(', go to '), ...cellRuns(where)] : []),
          ],
          { indent: { left: 560 }, spacing: { after: 6 } },
        ),
      ),
    ]),
  ]);
  const firstPage = [
    para(runs(`Deployment runbook ${outline.number}`, { color: '52607A' })),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 160 },
      children: [new Bookmark({ id: 'top', children: runs(outline.title) })],
    }),
    ...(outline.overview ? [para(runs(outline.overview))] : []),
    grid(factWidths, facts),
    ...(outline.start ? comeBack(outline.start) : []),
    title('Contents', HeadingLevel.HEADING_1, 'contents'),
  ];
  const parts = outline.groups.flatMap((g) => g.sections).flatMap((s) => section(s, pictures));
  const headingStyle = (size, color = NAVY) => ({ run: { size, bold: true, color } });
  const footer = new Paragraph({
    children: [
      new TextRun({ text: `${outline.number}   Page `, size: 17 }),
      new TextRun({ children: [PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 17 }),
    ],
  });
  const area = (type, children, column) => ({
    properties: { type, column, page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
    footers: { default: new Footer({ children: [footer] }) },
    children,
  });
  const doc = new Document({
    creator: 'Orion Runbook',
    title: outline.title,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22 } },
        title: headingStyle(44),
        heading1: headingStyle(32),
        heading2: headingStyle(26),
        heading3: headingStyle(23, '172033'),
      },
    },
    sections: [
      area(SectionType.CONTINUOUS, firstPage),
      area(SectionType.CONTINUOUS, contents, { count: 2, space: 400 }), // two columns, so it stays on page 1
      area(SectionType.CONTINUOUS, parts), // continuous: only then does Word make the two columns equally long
    ],
  });
  return Packer.toBuffer(doc);
}
