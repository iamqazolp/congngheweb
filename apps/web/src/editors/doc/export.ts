import type { JSONContent } from '@tiptap/react';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInlineMarks(node: JSONContent): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') return '';

  let text = node.text ?? '';
  const marks = node.marks ?? [];
  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        text = `**${text}**`;
        break;
      case 'italic':
        text = `*${text}*`;
        break;
      case 'strike':
        text = `~~${text}~~`;
        break;
      case 'code':
        text = `\`${text}\``;
        break;
      case 'underline':
        text = `<u>${text}</u>`;
        break;
      case 'highlight':
        text = `<mark>${text}</mark>`;
        break;
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        text = href ? `[${text}](${href})` : text;
        break;
      }
      default:
        break;
    }
  }
  return text;
}

function renderInlineContent(content?: JSONContent[]): string {
  if (!content) return '';
  return content.map(renderInlineMarks).join('');
}

function renderBlock(node: JSONContent, listDepth = 0): string {
  switch (node.type) {
    case 'doc':
      return (node.content ?? []).map((child) => renderBlock(child, 0)).join('\n\n').trim() + '\n';

    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `${'#'.repeat(level)} ${renderInlineContent(node.content)}`;
    }

    case 'paragraph':
      return renderInlineContent(node.content);

    case 'blockquote':
      return (node.content ?? [])
        .map((child) => renderBlock(child, listDepth))
        .join('\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');

    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map((c) => c.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }

    case 'horizontalRule':
      return '---';

    case 'image': {
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
      return `![${alt}](${src})`;
    }

    case 'bulletList': {
      const indent = '  '.repeat(listDepth);
      return (node.content ?? [])
        .map((item) => {
          const inner = (item.content ?? [])
            .map((child) => renderBlock(child, listDepth + 1))
            .join('\n');
          return `${indent}- ${inner}`;
        })
        .join('\n');
    }

    case 'orderedList': {
      const indent = '  '.repeat(listDepth);
      return (node.content ?? [])
        .map((item, idx) => {
          const inner = (item.content ?? [])
            .map((child) => renderBlock(child, listDepth + 1))
            .join('\n');
          return `${indent}${idx + 1}. ${inner}`;
        })
        .join('\n');
    }

    case 'taskList': {
      const indent = '  '.repeat(listDepth);
      return (node.content ?? [])
        .map((item) => {
          const checked = item.attrs?.checked ? 'x' : ' ';
          const inner = (item.content ?? [])
            .map((child) => renderBlock(child, listDepth + 1))
            .join('\n');
          return `${indent}- [${checked}] ${inner}`;
        })
        .join('\n');
    }

    case 'table': {
      const rows = node.content ?? [];
      if (rows.length === 0) return '';
      const formattedRows = rows.map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((child) => renderBlock(child, 0).replace(/\n+/g, ' ').trim())
            .join(' '),
        ),
      );
      const colCount = formattedRows[0]?.length ?? 0;
      if (colCount === 0) return '';
      const header = `| ${formattedRows[0].join(' | ')} |`;
      const divider = `| ${Array(colCount).fill('---').join(' | ')} |`;
      const body = formattedRows.slice(1).map((r) => `| ${r.join(' | ')} |`);
      return [header, divider, ...body].join('\n');
    }

    default:
      if (node.content) {
        return node.content.map((child) => renderBlock(child, listDepth)).join('\n');
      }
      return '';
  }
}

export function tipTapJsonToMarkdown(doc: JSONContent): string {
  return renderBlock(doc, 0);
}

export function buildStandaloneHtml(title: string, bodyHtml: string): string {
  const safeTitle = escapeHtml(title || 'Untitled Document');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      padding: 48px 20px;
      background: #F7F8FA;
      color: #0F172A;
      font-family: "IBM Plex Sans", system-ui, -apple-system, sans-serif;
      font-size: 15px;
      line-height: 1.65;
    }
    article {
      max-width: 760px;
      margin: 0 auto;
      padding: 56px 64px;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
    }
    h1, h2, h3 {
      font-family: "Bricolage Grotesque", system-ui, sans-serif;
      color: #0F172A;
      line-height: 1.25;
      letter-spacing: -0.02em;
    }
    h1 { font-size: 2rem; margin: 0 0 0.75rem; }
    h2 { font-size: 1.4rem; margin: 2rem 0 0.65rem; }
    h3 { font-size: 1.1rem; margin: 1.5rem 0 0.5rem; }
    p { margin: 0 0 0.9rem; }
    a { color: #1D4ED8; text-decoration: underline; }
    blockquote {
      margin: 1.25rem 0;
      padding: 0.25rem 1rem;
      border-left: 3px solid #CBD5E1;
      color: #475569;
    }
    code {
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 0.875em;
      background: #ECEFF4;
      padding: 0.15em 0.35em;
      border-radius: 4px;
    }
    pre {
      background: #0F172A;
      color: #F8FAFC;
      padding: 16px;
      border-radius: 8px;
      overflow-x: auto;
    }
    pre code { background: transparent; padding: 0; color: inherit; }
    mark { background: #FEF08A; color: #0F172A; padding: 0 2px; border-radius: 3px; }
    hr { border: 0; border-top: 1px solid #E2E8F0; margin: 2rem 0; }
    img { max-width: 100%; border-radius: 8px; border: 1px solid #E2E8F0; }
    table { width: 100%; border-collapse: collapse; margin: 1.25rem 0; }
    th, td { border: 1px solid #E2E8F0; padding: 8px 12px; text-align: left; }
    th { background: #F7F8FA; font-weight: 600; }
    ul[data-type="taskList"] { list-style: none; padding-left: 0; }
    ul[data-type="taskList"] li { display: flex; align-items: flex-start; gap: 8px; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      article { border: 0; box-shadow: none; padding: 0; }
    }
  </style>
</head>
<body>
  <article>
    ${bodyHtml}
  </article>
</body>
</html>`;
}

export function slugifyFilename(title: string): string {
  const cleaned = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'document';
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
