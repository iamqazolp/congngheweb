import type { JSONContent } from '@tiptap/react';

const encoder = new TextEncoder();

// Standard IEEE 802.3 CRC32 lookup table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(view: DataView, offset: number, val: number) {
  view.setUint16(offset, val & 0xffff, true);
}

function writeU32(view: DataView, offset: number, val: number) {
  view.setUint32(offset, val >>> 0, true);
}

/**
 * Pure TypeScript ZIP builder (STORE / uncompressed method 0) — zero external dependencies,
 * compatible with Microsoft Word, LibreOffice Writer, Google Docs, and Apple Pages.
 */
function buildZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeU32(lv, 0, 0x04034b50); // Local file header signature
    writeU16(lv, 4, 20); // Version needed
    writeU16(lv, 6, 0x0800); // UTF-8 flag
    writeU16(lv, 8, 0); // Store (no compression)
    writeU16(lv, 10, 0); // Mod time
    writeU16(lv, 12, 0); // Mod date
    writeU32(lv, 14, crc);
    writeU32(lv, 18, size);
    writeU32(lv, 22, size);
    writeU16(lv, 26, nameBytes.length);
    writeU16(lv, 28, 0);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, entry.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeU32(cv, 0, 0x02014b50); // Central dir signature
    writeU16(cv, 4, 20); // Version made by
    writeU16(cv, 6, 20); // Version needed
    writeU16(cv, 8, 0x0800); // UTF-8 flag
    writeU16(cv, 10, 0); // Store
    writeU16(cv, 12, 0);
    writeU16(cv, 14, 0);
    writeU32(cv, 16, crc);
    writeU32(cv, 20, size);
    writeU32(cv, 24, size);
    writeU16(cv, 28, nameBytes.length);
    writeU16(cv, 30, 0);
    writeU16(cv, 32, 0);
    writeU16(cv, 34, 0);
    writeU16(cv, 36, 0);
    writeU32(cv, 38, 0);
    writeU32(cv, 42, offset);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.byteLength + size;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeU32(ev, 0, 0x06054b50); // End of central directory signature
  writeU16(ev, 4, 0);
  writeU16(ev, 6, 0);
  writeU16(ev, 8, entries.length);
  writeU16(ev, 10, entries.length);
  writeU32(ev, 12, centralSize);
  writeU32(ev, 16, offset);
  writeU16(ev, 20, 0);

  const totalSize = offset + centralSize + eocd.byteLength;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  output.set(eocd, cursor);
  return output;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function renderInlineRuns(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  let xml = '';

  for (const node of nodes) {
    if (node.type === 'text') {
      const text = node.text ?? '';
      const marks = node.marks ?? [];
      const rPrParts: string[] = [];
      for (const mark of marks) {
        if (mark.type === 'bold') rPrParts.push('<w:b/>');
        else if (mark.type === 'italic') rPrParts.push('<w:i/>');
        else if (mark.type === 'underline') rPrParts.push('<w:u w:val="single"/>');
        else if (mark.type === 'strike') rPrParts.push('<w:strike/>');
        else if (mark.type === 'code') {
          rPrParts.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>');
          rPrParts.push('<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>');
        } else if (mark.type === 'highlight') {
          rPrParts.push('<w:highlight w:val="yellow"/>');
        } else if (mark.type === 'link') {
          rPrParts.push('<w:color w:val="1D4ED8"/>');
          rPrParts.push('<w:u w:val="single"/>');
        }
      }
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
      xml += `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
    } else if (node.type === 'hardBreak') {
      xml += '<w:r><w:br/></w:r>';
    } else if (node.content) {
      xml += renderInlineRuns(node.content);
    }
  }

  return xml;
}

function wrapParagraph(innerRuns: string, pPr = ''): string {
  const propTag = pPr ? `<w:pPr>${pPr}</w:pPr>` : '';
  return `<w:p>${propTag}${innerRuns}</w:p>`;
}

function renderBlockNodes(nodes: JSONContent[] | undefined, listPrefix?: string): string {
  if (!nodes || nodes.length === 0) return '';
  let xml = '';

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
        const runs = renderInlineRuns(node.content);
        xml += wrapParagraph(runs, `<w:pStyle w:val="Heading${level}"/>`);
        break;
      }

      case 'paragraph': {
        const prefixRun = listPrefix
          ? `<w:r><w:t xml:space="preserve">${escapeXml(listPrefix)}</w:t></w:r>`
          : '';
        const runs = prefixRun + renderInlineRuns(node.content);
        const pPr = listPrefix ? '<w:ind w:left="360"/>' : '';
        xml += wrapParagraph(runs, pPr);
        break;
      }

      case 'bulletList': {
        for (const item of node.content ?? []) {
          xml += renderBlockNodes(item.content, '• ');
        }
        break;
      }

      case 'orderedList': {
        let index = Number(node.attrs?.start ?? 1);
        for (const item of node.content ?? []) {
          xml += renderBlockNodes(item.content, `${index}. `);
          index += 1;
        }
        break;
      }

      case 'taskList': {
        for (const item of node.content ?? []) {
          const checked = Boolean(item.attrs?.checked);
          xml += renderBlockNodes(item.content, checked ? '[x] ' : '[ ] ');
        }
        break;
      }

      case 'blockquote': {
        const innerText = renderBlockNodes(node.content);
        // Apply left border & indentation to quoted paragraphs
        xml += innerText.replaceAll(
          '<w:p>',
          '<w:p><w:pPr><w:ind w:left="480"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="CBD5E1"/></w:pBdr></w:pPr>',
        );
        break;
      }

      case 'codeBlock': {
        const codeText = (node.content ?? []).map((n) => n.text ?? '').join('');
        const lines = codeText.split('\n');
        for (const line of lines) {
          xml += wrapParagraph(
            `<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`,
            '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/><w:spacing w:before="40" w:after="40"/>',
          );
        }
        break;
      }

      case 'horizontalRule': {
        xml += wrapParagraph(
          '',
          '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr>',
        );
        break;
      }

      case 'table': {
        let rowsXml = '';
        for (const row of node.content ?? []) {
          if (row.type !== 'tableRow') continue;
          let cellsXml = '';
          for (const cell of row.content ?? []) {
            const isHeader = cell.type === 'tableHeader';
            const cellBody = renderBlockNodes(cell.content) || '<w:p/>';
            const tcPr = isHeader
              ? '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr>'
              : '<w:tcPr/>';
            cellsXml += `<w:tc>${tcPr}${cellBody}</w:tc>`;
          }
          rowsXml += `<w:tr>${cellsXml}</w:tr>`;
        }
        xml += `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
        break;
      }

      case 'image': {
        const alt = String(node.attrs?.alt || node.attrs?.src || 'Image');
        xml += wrapParagraph(
          `<w:r><w:rPr><w:i/><w:color w:val="64748B"/></w:rPr><w:t>[Image: ${escapeXml(alt)}]</w:t></w:r>`,
        );
        break;
      }

      default: {
        if (node.content) {
          xml += renderBlockNodes(node.content);
        }
        break;
      }
    }
  }

  return xml;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
        <w:sz w:val="22"/>
        <w:color w:val="0F172A"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="140" w:line="276" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="334155"/></w:rPr>
  </w:style>
</w:styles>`;

export function buildDocxBytes(title: string, docJson: JSONContent): Uint8Array {
  const bodyBlocks = renderBlockNodes(docJson.content);
  const content =
    bodyBlocks.length > 0
      ? bodyBlocks
      : wrapParagraph(
          `<w:r><w:t>${escapeXml(title || 'Untitled Document')}</w:t></w:r>`,
          '<w:pStyle w:val="Heading1"/>',
        );

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${content}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildZip([
    { name: '[Content_Types].xml', data: encoder.encode(CONTENT_TYPES_XML) },
    { name: '_rels/.rels', data: encoder.encode(ROOT_RELS_XML) },
    { name: 'word/_rels/document.xml.rels', data: encoder.encode(DOC_RELS_XML) },
    { name: 'word/styles.xml', data: encoder.encode(STYLES_XML) },
    { name: 'word/document.xml', data: encoder.encode(documentXml) },
  ]);
}

export async function downloadDocx(title: string, docJson: JSONContent): Promise<void> {
  const bytes = buildDocxBytes(title, docJson);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'document';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
