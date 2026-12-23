// Writes a runbook as a Word document, with the screenshots.
import {
  ImageRun,
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  HeadingLevel,
  Footer,
  PageNumber,
  BorderStyle,
  ShadingType,
  TableLayoutType,
} from 'docx';
import { textOf } from '../html.js';

const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'C9CFD6' };
const STATUS = {
  todo: 'Not started',
  doing: 'In progress',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  na: 'Not needed',
};
const W = 9700;

const runs = (text, o = {}) =>
  String(text ?? '')
    .split('\n')
    .map((t, i) => new TextRun({ text: t, break: i ? 1 : 0, ...o }));
const para = (text, o = {}) => new Paragraph({ children: runs(text, o), spacing: { after: 80 } });
const head = (text, level) =>
  new Paragraph({ text, heading: level, keepNext: true, spacing: { before: 280, after: 120 } });

function table(rows, widths, header = true) {
  const total = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round((x / total) * W));
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: w,
    layout: TableLayoutType.FIXED,
    rows: rows.map(
      (r, i) =>
        new TableRow({
          tableHeader: header && i === 0,
          cantSplit: true,
          children: r.map(
            (c, j) =>
              new TableCell({
                width: { size: w[j], type: WidthType.DXA },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                borders: { top: LINE, bottom: LINE, left: LINE, right: LINE },
                shading:
                  (header && i === 0) || (!header && j === 0) ? { type: ShadingType.CLEAR, fill: 'EEF2F5' } : undefined,
                children: [para(c || '', { bold: (header && i === 0) || (!header && j === 0), size: 19 })],
              }),
          ),
        }),
    ),
  });
}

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

const MAX_WIDTH = 600;
const MAX_HEIGHT = 640;

/** The pictures of one step: those from the procedure, then those added as evidence. */
async function picturesOf(step, getPicture) {
  const html = [
    step.warning,
    step.where,
    step.action,
    step.body,
    step.expected,
    step.ifNot,
    step.evidence,
    step.note,
  ].join(' ');
  const fromText = [...html.matchAll(/\/api\/assets\/([0-9a-f]{40})/g)].map((m) => ({ id: m[1] }));
  const fromTeam = step.proof.map((p) => ({
    id: p.id,
    caption: `Evidence added by ${p.by}, ${p.at.replace('T', ' ').slice(0, 16)} (UTC)`,
  }));
  const out = [];
  for (const { id, caption } of [...fromText, ...fromTeam]) {
    const picture = await getPicture(id);
    const size = picture && pictureSize(picture.data, picture.type);
    if (!size?.width || !size.height) {
      out.push(para('(A picture is here in the app.)'));
      continue;
    }
    const scale = Math.min(1, MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
    const type = picture.type.replace('image/', '').replace('jpeg', 'jpg');
    out.push(
      new Paragraph({
        spacing: { before: 120, after: 60 },
        children: [
          new ImageRun({
            type,
            data: picture.data,
            transformation: { width: Math.round(size.width * scale), height: Math.round(size.height * scale) },
          }),
        ],
      }),
    );
    if (caption) out.push(para(caption, { size: 18 }));
  }
  return out;
}

/** getPicture(id) returns { data, type } for a stored picture. */
export async function toWord(v, getPicture) {
  const r = v.release;
  const when = (s) => (s ? s.replace('T', ' ').slice(0, 16) : '');
  const kids = [
    new Paragraph({ text: r.title, heading: HeadingLevel.TITLE }),
    para(`Deployment runbook ${v.number}`, { size: 24 }),
    table(
      [
        ['Status', v.statusLabel + (v.closure ? `, ${v.closure.outcomeLabel}` : '')],
        ['Change number', r.changeNumber || 'Not entered'],
        ['Release ticket', r.jiraKey || 'None'],
        ['Release type', r.type],
        ['Release branch', r.branch || 'Not given'],
        ['Downtime', r.downtime ? 'Yes' : 'No'],
        ...(r.clusters || []).map((c) => [`${c.env} cluster`, c.value]),
        ['UAT date', r.dates?.uat || ''],
        ['PROD date', r.dates?.prod || 'Not set'],
        ['Change window', [when(r.windowStart), when(r.windowEnd)].filter(Boolean).join(' to ') || 'Not set'],
        ['Deployer', r.deployer || 'Not set'],
        ['Backout owner', r.backoutOwner || 'Not set'],
      ],
      [3, 7],
      false,
    ),
  ];
  if (v.closure)
    kids.push(
      head('Result', HeadingLevel.HEADING_1),
      para(v.closure.summary),
      para(`Closed by ${v.closure.by} on ${when(v.closure.at)} (UTC)`),
      ...(v.closure.exceptions ? [para(`Open items accepted at closure: ${v.closure.exceptions}`)] : []),
    );
  if (v.gaps.length)
    kids.push(
      head('Still missing', HeadingLevel.HEADING_1),
      table(
        [
          ['Importance', 'What'],
          ...[...v.gaps]
            .sort((a, b) => (a.level === 'stop' ? 0 : 1) - (b.level === 'stop' ? 0 : 1))
            .map((g) => [g.level === 'stop' ? 'Must fix' : 'Check', g.text]),
        ],
        [2, 8],
      ),
    );
  kids.push(
    head('What is being deployed', HeadingLevel.HEADING_1),
    table(
      [
        ['Name', 'Build', 'Last good PROD build', 'Jira'],
        ...r.targets.map((t) => [
          t.name,
          t.build || 'Not entered',
          v.last[t.id]?.PROD ? `${v.last[t.id].PROD.build} (${v.last[t.id].PROD.at.slice(0, 10)})` : 'Not recorded',
          t.jiras.join(', '),
        ]),
      ],
      [3, 2, 3, 3],
    ),
  );
  for (const t of r.targets)
    if (t.plugins?.length)
      kids.push(
        head(`Plugin versions: ${t.name}`, HeadingLevel.HEADING_2),
        table(
          [['Package', 'Version', 'Integrity'], ...t.plugins.map((p) => [p.package, p.version, p.integrity])],
          [3, 1.4, 5],
        ),
      );
  if (r.items?.length)
    kids.push(
      head('Changes in this release', HeadingLevel.HEADING_1),
      table(
        [
          ['Change', 'Jira', 'Assignee', 'Comments'],
          ...r.items.map((i) => [i.feature, i.jira.join(', '), i.assignee, i.comments]),
        ],
        [4, 2, 1.6, 3],
      ),
    );
  kids.push(
    head('Deployment record', HeadingLevel.HEADING_1),
    table(
      [
        ['Name', 'Environment', 'Build', 'Result', 'By', 'Time (UTC)'],
        ...r.targets.flatMap((t) =>
          Object.entries(v.matrix[t.id] || {}).map(([e, m]) => [
            t.name,
            e,
            m.build || '',
            m.statusLabel,
            m.by || '',
            when(m.at),
          ]),
        ),
      ],
      [3, 1.8, 1.3, 1.8, 1.8, 2],
    ),
  );

  const groups = [
    ['before', 'Before the change window'],
    ['during', 'During the change window'],
    ['after', 'After the deployment'],
    ['if-needed', 'Only if needed'],
  ];
  for (const [w, label] of groups) {
    const ps = v.phases.filter((p) => p.when === w);
    if (!ps.length) continue;
    kids.push(new Paragraph({ text: label, heading: HeadingLevel.HEADING_1, pageBreakBefore: true }));
    for (const p of ps) {
      kids.push(head(p.title, HeadingLevel.HEADING_2));
      const t = p.showVariables && r.targets.find((x) => x.id === p.targetId);
      if (t?.variables?.length)
        kids.push(
          table(
            [
              ['Variable', 'Type', 'DEV', 'UAT', 'PROD', 'COB'],
              ...t.variables.map((x) => [
                x.name,
                x.type,
                ...['DEV', 'UAT', 'PROD', 'COB'].map((e) => (x.sensitive ? 'In Vault' : x.values?.[e] || '')),
              ]),
            ],
            [3, 0.8, 2, 2, 2, 2],
          ),
        );
      if (p.showDatabase)
        kids.push(
          para(`Change: ${r.database.notes || 'Not described'}`),
          para(`How to reverse it: ${r.database.rollback || 'Not described'}`),
        );
      for (const s of p.steps) {
        kids.push(head(`${s.id}  ${s.title}`, HeadingLevel.HEADING_3));
        const rows = [
          ['Before you start', s.warning],
          ['When', s.when],
          ['Where', s.where],
          ['Do', s.action],
          ['Details', s.body],
          ['Expected', s.expected],
          ['If not', s.ifNot],
          ['Evidence', s.evidence],
        ]
          .map(([k, h]) => [k, h ? textOf(h) : ''])
          .filter(([, t]) => t);
        rows.push(['Status', [STATUS[s.status], s.by, when(s.at), s.comment].filter(Boolean).join(', ')]);
        kids.push(table(rows, [2, 8], false), ...(await picturesOf(s, getPicture)));
      }
    }
  }
  kids.push(
    head('Sign-offs', HeadingLevel.HEADING_1),
    table(
      [
        ['Role', 'Decision', 'Name', 'Time (UTC)', 'Comment'],
        ...v.signoffs.map((s) => [s.role, s.statusLabel, s.name || '', when(s.at), s.comment || '']),
      ],
      [2, 2, 2, 2, 4],
    ),
  );
  if (v.updates.length)
    kids.push(
      head('Updates from the team', HeadingLevel.HEADING_1),
      table(
        [['Time (UTC)', 'From', 'Update'], ...v.updates.map((u) => [when(u.at), `${u.by} (${u.role})`, u.text])],
        [2, 3, 7],
      ),
    );
  kids.push(
    head('Documents used', HeadingLevel.HEADING_1),
    table(
      [
        ['Document', 'Version'],
        ...v.documents.map((d) => [d.name + (d.starter ? ' (built-in example)' : ''), String(d.version)]),
      ],
      [8, 2],
    ),
  );
  kids.push(
    head('Activity record', HeadingLevel.HEADING_1),
    table([['Time (UTC)', 'Who', 'What'], ...v.log.map((l) => [when(l.at), l.by, l.text])], [2, 2, 8]),
  );

  const doc = new Document({
    creator: 'Orion Runbook',
    title: r.title,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 21 } },
        title: { run: { size: 44, bold: true, color: '16324A' } },
        heading1: { run: { size: 30, bold: true, color: '16324A' } },
        heading2: { run: { size: 25, bold: true, color: '16324A' } },
        heading3: { run: { size: 22, bold: true } },
      },
    },
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `${v.number}  Page `, size: 17 }),
                  new TextRun({ children: [PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 17 }),
                ],
              }),
            ],
          }),
        },
        children: kids,
      },
    ],
  });
  return Packer.toBuffer(doc);
}
