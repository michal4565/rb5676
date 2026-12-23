// Turns a Word document into clean HTML. Screenshots are saved and stay where they were in the text.
// Markdown and HTML files work too; the built-in example procedures are Markdown.
import path from 'node:path';
import mammoth from 'mammoth';
import { Marked } from 'marked';
import { clean, esc } from '../html.js';

// <SERVICE_NAME> in Markdown is a placeholder, not an HTML tag, so it is shown as text.
const REAL_TAG = /^<\/?(br|b|i|em|strong|code|pre|table|thead|tbody|tr|td|th|p|ul|ol|li|h[1-6]|a|hr)\b/;
const md = new Marked({ renderer: { html: ({ text }) => (REAL_TAG.test(text) ? text : esc(text)) } });

const IMG = /^image\/(png|jpe?g|gif|webp)$/;

/** Returns clean HTML. Pictures are saved through saveImage and linked. onLostPicture is told about each one a browser cannot show. */
export async function toHtml(name, buffer, saveImage, onLostPicture = () => {}) {
  const ext = path.extname(name).toLowerCase();
  let html;
  if (ext === '.docx') {
    const mono = mammoth.transforms.run((r) =>
      /courier|consol|mono|menlo/i.test(r.font || '') ? { ...r, styleId: 'RbCode', styleName: 'RbCode' } : r,
    );
    // Large text without a heading style is still a heading.
    const bigText = mammoth.transforms.paragraph((p) => {
      const runs = mammoth.transforms
        .getDescendantsOfType(p, 'run')
        .filter((r) => r.children?.some((c) => c.type === 'text' && c.value.trim()));
      const big =
        runs.length &&
        !/^heading|^title/i.test(p.styleName || '') &&
        runs.some((r) => r.fontSize >= 15) &&
        runs.every((r) => !r.fontSize || r.fontSize >= 9);
      const len = runs.flatMap((r) => r.children).reduce((n, c) => n + (c.value?.length || 0), 0);
      return big && len < 120 ? { ...p, styleId: 'Heading2', styleName: 'Heading 2' } : p;
    });
    const res = await mammoth.convertToHtml(
      { buffer },
      {
        transformDocument: (d) => bigText(mono(d)),
        styleMap: [
          "r[style-name='RbCode'] => code",
          "r[style-name='Verbatim Char'] => code",
          "r[style-name='HTML Code'] => code",
          "p[style-name='Source Code'] => pre:separator('\n')",
          "p[style-name='HTML Preformatted'] => pre:separator('\n')",
          "p[style-name='Title'] => h1:fresh",
          "p[style-name='Subtitle'] => p:fresh",
        ],
        convertImage: mammoth.images.imgElement(async (img) => {
          if (!IMG.test(img.contentType)) {
            onLostPicture();
            return { src: '' };
          }
          return { src: `/api/assets/${await saveImage(await img.readAsBuffer(), img.contentType)}` };
        }),
      },
    );
    html = res.value;
  } else if (['.md', '.markdown', '.txt'].includes(ext)) {
    html = await md.parse(buffer.toString('utf8'));
  } else if (['.html', '.htm'].includes(ext)) {
    html = buffer.toString('utf8');
  } else {
    throw Object.assign(
      new Error(
        ext === '.doc'
          ? 'This is an old Word file. Open it in Word, choose Save As, pick "Word Document (.docx)", and upload that one.'
          : 'Choose a Word file (.docx).',
      ),
      { status: 400 },
    );
  }
  return clean(html.replace(/<\/code><code>/g, ''));
}
