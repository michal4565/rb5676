import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun } from 'docx';

const b = (t) => new Paragraph({ text: t, bullet: { level: 0 } });
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Same shape as the "STEP SVC-CFG-02" documents. */
export const stepDoc = (ns = 'team-svcs-orion-000001') =>
  Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: 'Service Config Changes', heading: HeadingLevel.HEADING_1 }),
            new Paragraph({ text: 'Rules', heading: HeadingLevel.HEADING_2 }),
            b('A secret never leaves Vault.'),
            new Paragraph({
              text: 'STEP SVC-CFG-03 — Sensitive variables: write to Vault (types B and D)',
              heading: HeadingLevel.HEADING_3,
            }),
            b('Meta: v1 | Last tested: not tested | CHG tag: implementation'),
            b('Do: Create each secret. Get the value in the approved way (TBD, OI-63).'),
            b('Expected: The secret exists.'),
            new Paragraph({
              text: 'STEP SVC-CFG-05 — Not sensitive: add the value in each environment file',
              heading: HeadingLevel.HEADING_3,
            }),
            b('Meta: v1 | CHG tag: implementation'),
            b('Where: The values file in <SERVICE_REPO>'),
            b('Do: Add <NAME>: <VALUE>'),
            new Paragraph({
              children: [
                new TextRun({ text: 'STEP SVC-CFG-10 — Check the value after each environment deploys', bold: true }),
              ],
            }),
            b('Meta: v1 | CHG tag: post-check'),
            new Paragraph({
              bullet: { level: 0 },
              children: [
                new TextRun('Do: Run '),
                new TextRun({ text: `oc get configmap -n ${ns} | grep <SERVICE_NAME>`, font: 'Courier New' }),
              ],
            }),
            new Paragraph({
              text: 'STEP SVC-CFG-12 — Remove old variables, after success only',
              heading: HeadingLevel.HEADING_3,
            }),
            b('Do: Open a clean-up PR.'),
          ],
        },
      ],
    }),
  );

/** A short procedure with one step, some text and a number of pictures. */
export const postDoc = (text, pictures) =>
  Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: 'STEP POST-01 — Test the portal', heading: HeadingLevel.HEADING_3 }),
            b(`Do: ${text}`),
            ...Array.from(
              { length: pictures },
              () =>
                new Paragraph({
                  children: [new ImageRun({ type: 'png', data: PNG, transformation: { width: 20, height: 20 } })],
                }),
            ),
          ],
        },
      ],
    }),
  );

/** Same shape as Config-Update.docx: large coloured text, [n] steps, a picture. */
export const numberedDoc = (ns = 'teem-svcs-orion-000001', secret = '[ {"WS_MANAGER_TOKEN": "******"} ]') =>
  Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: 'ConfigMap (Non-Sensitive Values) – Service', size: 40, color: '00AAEE' }),
              ],
            }),
            new Paragraph('[1] Collect Values for each ENV as follow:'),
            new Paragraph('Expected 4 values, one per environment.'),
            new Paragraph('[2] ENV values files:'),
            new Paragraph("Add <NAME>: '<VALUE>' to every env file"),
            new Paragraph({
              children: [new ImageRun({ type: 'png', data: PNG, transformation: { width: 20, height: 20 } })],
            }),
            new Paragraph({ children: [new TextRun({ text: 'ConfigMap (Non-Sensitive Values) – RHDH', size: 40 })] }),
            new Paragraph('[1] Collect Values'),
            new Paragraph('[4] Also add same in file under upstream: and indent to right one TAB'),
            new Paragraph('[7] Verify :'),
            new Paragraph(`$ oc get configmap <orion-app-cm-rhdh-XX> -n ${ns} -o yaml`),
            new Paragraph({
              children: [new TextRun({ text: 'Secrets (Sensitive Values) – Any orion Service.', size: 40 })],
            }),
            new Paragraph('[2] Login into Vault to get User Token'),
            new Paragraph('curl --request POST $VAULT_ADDR/v1/auth/ldap/login/ID -o output.json   grep client_token'),
            new Paragraph('[4] Write Secrets'),
            new Paragraph(`curl --header "X-Vault-Token: $VAULT_TOKEN" --request POST --data '{ "data": ${secret} }'`),
          ],
        },
      ],
    }),
  );

const jiraMacro = (k) =>
  `<ac:structured-macro ac:name="jira"><ac:parameter ac:name="server">Jira</ac:parameter><ac:parameter ac:name="key">${k}</ac:parameter></ac:structured-macro>`;
const expand = (t, body) =>
  `<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">${t}</ac:parameter><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
const pr = (repo, n) =>
  `<a href="https://git.example.com/org/000001.orion.${repo}/pull/${n}">https://git.example.com/org/000001.orion.${repo}/pull/${n}</a>`;

/** Same shape as the Orion Release page: closed panels with three tables each. */
export const pageStorage = `<h1>Orion Release</h1>${expand('Orion Release - 12/04 - Completed', '<table><tbody><tr><th>PROD Release</th><td>12/04/2026</td></tr></tbody></table>')}${expand(
  'Orion Release - CVE Remediation - 12/29 - In Test',
  `
<table><tbody><tr><th>DEV Release</th><td>12/16/2026</td></tr><tr><th>Final Release PR Call</th><td>12/25/2026</td></tr><tr><th>UAT Release</th><td>12/22/2026</td></tr><tr><th>CHANGE Number</th><td>TBD</td></tr><tr><th>PROD Release</th><td>12/29/2026</td></tr><tr><th>UAT Release Regression</th><td>${jiraMacro('DEMO-986')}</td></tr></tbody></table>
<table><tbody><tr><td>OneApproval Service</td><td>main</td></tr><tr><td>CIMS Service</td><td>main</td></tr><tr><td>Orion Services</td><td>main</td></tr><tr><td>Workspace Manager</td><td></td></tr></tbody></table>
<table><tbody><tr><th>Feature/Patch</th><th>Jira</th><th>Assignee</th><th>DEV QA Status</th><th>UAT QA Status</th><th>PR</th><th>Comments</th><th>Platform SignOff</th><th>Deployable Service</th><th>Dependency</th><th>Benefits</th></tr>
<tr><td><p>Spring Boot, Java Security Updates for below services</p><p>- OneApproval Service<br/>- CIMS Service<br/>- Orion Service</p></td><td>${jiraMacro('DEMO-759')}</td><td>Alex</td><td>NA</td><td></td><td><p>${pr('oneapproval', 52)}</p><p>${pr('cims-services', 53)}</p><p>${pr('orion-services', 36)}</p></td><td>No functionality change. QA will perform regression in UAT</td><td></td><td><p>- OneApproval Service</p><p>- CIMS Service</p><p>- Orion Service</p></td><td>No</td><td></td></tr>
<tr><td>Container image remediation: team-svcs-workspace-manager</td><td>${jiraMacro('DEMO-191')}</td><td>Sam</td><td>NA</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody></table>`,
)}`;

const p = (...t) => ({
  type: 'paragraph',
  content: t.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)),
});
const issue = (key, summary, lines, extra = {}) => ({
  key,
  names: { customfield_1: 'Secret/Config Update', customfield_2: 'Restart Required' },
  fields: {
    summary,
    status: { name: 'In Progress' },
    issuetype: { name: 'Task' },
    components: [],
    description: { type: 'doc', content: lines.map((l) => p(l)) },
    comment: { comments: [] },
    issuelinks: [],
    ...extra,
  },
});
export const SHA = `sha512-${'Ab3'.repeat(28)}Ab==`;
export const issues = {
  'DEMO-500': issue(
    'DEMO-500',
    'RFP: Orion release 12/29',
    [
      'Deployable Service: OneApproval Service, CIMS Service, Orion Services, Workspace Manager and RHDH',
      'Deploy Owner: Pat',
      'Database update: No',
      'Workspace Manager: vault update is required for WS_MANAGER_TOKEN',
      'Jira(PR) List :',
      'DEMO-759 : Java updates',
      'DEMO-191 : Container image remediation',
      'DEMO-600 : New devspaces plugin',
    ],
    {
      customfield_1: { value: 'Yes' },
      customfield_2: { value: 'Yes' },
      issuelinks: [{ type: { outward: 'relates to' }, outwardIssue: { key: 'DEMO-191' } }],
    },
  ),
  'DEMO-191': issue('DEMO-191', 'Container image remediation: workspace manager', [
    'Update the CLUSTER_API_URL config for each environment',
    'api_token: abc123DEF456ghi789',
  ]),
  'DEMO-759': issue('DEMO-759', 'Spring Boot, Java Security Updates', ['Upgrade packages. No config change.']),
  'DEMO-600': issue('DEMO-600', 'New devspaces plugin', [
    `- integrity: ${SHA}`,
    "  package: '@orion/plugin-devspaces@1.4.2'",
  ]),
};

/** Same shape as a real release ticket: every detail is a "Label : value" line in the description. Names are made up. */
const line = (...t) => p(...t);
const listOf = (type, ...rows) => ({ type, content: rows.map((r) => ({ type: 'listItem', content: [p(r)] })) });
export const rfp = {
  key: 'C12345B-500',
  fields: {
    summary: 'Orion 12/03 Release - Self Service Plugin - RFT & RFP',
    status: { name: 'In Progress' },
    issuetype: { name: 'Task' },
    components: [],
    parent: { key: 'C12345B-400', fields: { summary: 'The epic' } },
    comment: { comments: [] },
    issuelinks: [],
    subtasks: [{ key: 'C12345B-590' }],
    description: {
      type: 'doc',
      content: [
        line('Deployable Service : Self Service Plugin'),
        line('Release Branch : release/2026_Q4_DEC03'),
        line('UAT Release Date : 25 Nov Nov 2026'),
        line('PROD Release Date :03 Dec 2026'),
        line('UAT Cluster : uat-one'),
        line('PROD & COB Cluster : prod-one, cob-one'),
        line('Restart Required : Yes'),
        line('Down time Required : Yes'),
        line('Overview : Fixes for the self service pages.'),
        line('Jira(PR) List :'),
        line('C12345B-501 : Network policy – Validation implementation'),
        line('C12345B-502 : Populate request_created_at on new event_queue inserts'),
        line('C12345B-503 : Field Order in OneApproval'),
        line('Action:'),
        listOf('bulletList', 'Deploy this to Orion UAT environment on Nov 25 and PROD & COB on 03 Dec, 2026'),
        line('Note : PRs has been merged to release branch.'),
        line('Secret/Config Update : No'),
        line('Validation after successful deployment :'),
        line('Validate the below.'),
        line('1. Validate the health of the service and validate the terminal log'),
      ],
    },
  },
};
