// "How to update": the rules for services and documents, from docs/HOW-TO-UPDATE.md.
// The text is put into the pages by "npm run build", so there is only one guide to keep up to date.
import { marked } from 'marked';
import { Html, Page, Section, go } from './lib.jsx';
import text from '../../docs/HOW-TO-UPDATE.md?raw';

const idOf = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Every "## heading" becomes one section of the page.
const [start, ...parts] = text.replace(/\r/g, '').split(/^## /m);
const TITLE = start.match(/^# (.+)$/m)[1];
const INTRO = marked.parse(start.replace(/^# .+$/m, ''));
const SECTIONS = parts.map((part) => {
  const end = part.indexOf('\n');
  const title = part.slice(0, end).trim();
  return { id: idOf(title), title, html: marked.parse(part.slice(end)) };
});

export function Guide() {
  return (
    <Page
      title={TITLE}
      actions={
        <>
          <button onClick={() => go('/settings#services')}>Change services</button>
          <button className="primary" onClick={() => go('/documents')}>
            Change documents
          </button>
        </>
      }
    >
      <div className="guide">
        <nav aria-label="In this guide">
          <b>In this guide</b>
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.title}
            </a>
          ))}
        </nav>
        <div className="stack">
          <Html html={INTRO} />
          {SECTIONS.map((s) => (
            <Section key={s.id} id={s.id} title={s.title}>
              <Html html={s.html} />
            </Section>
          ))}
        </div>
      </div>
    </Page>
  );
}
