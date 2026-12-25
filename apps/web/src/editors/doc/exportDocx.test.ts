import { describe, expect, it } from 'vitest';
import { buildDocxBytes } from './exportDocx';

describe('buildDocxBytes', () => {
  it('builds a valid OOXML ZIP archive containing headings, marks, lists, and tables', () => {
    const bytes = buildDocxBytes('Launch Plan', {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Q4 Launch & Rollout' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Key goal: ', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'Ship <v2> cleanly', marks: [{ type: 'italic' }] },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verify tests' }] }],
            },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Owner' }] }],
                },
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alice' }] }],
                },
              ],
            },
          ],
        },
      ],
    });

    // ZIP local file header signature: PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    // Since entries use STORE (uncompressed), XML parts are readable in the archive buffer
    const ascii = new TextDecoder().decode(bytes);
    expect(ascii).toContain('[Content_Types].xml');
    expect(ascii).toContain('word/document.xml');
    expect(ascii).toContain('word/styles.xml');
    expect(ascii).toContain('Q4 Launch &amp; Rollout');
    expect(ascii).toContain('<w:b/>');
    expect(ascii).toContain('Ship &lt;v2&gt; cleanly');
    expect(ascii).toContain('• ');
    expect(ascii).toContain('Verify tests');
    expect(ascii).toContain('<w:tbl>');
    expect(ascii).toContain('Alice');
  });
});
