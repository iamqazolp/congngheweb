import { Mark, Node, mergeAttributes } from '@tiptap/react';
import {
  addColumnAfter,
  addRowAfter,
  columnResizing,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  tableEditing,
} from '@tiptap/pm/tables';
import { TextSelection } from '@tiptap/pm/state';

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    customLink: {
      setLink: (attributes: { href: string; target?: string | null }) => ReturnType;
      unsetLink: () => ReturnType;
    };
    customImage: {
      setImage: (attributes: { src: string; alt?: string; title?: string }) => ReturnType;
    };
    customTable: {
      insertTable: (options?: { rows?: number; cols?: number; withHeaderRow?: boolean }) => ReturnType;
      addColumnAfter: () => ReturnType;
      deleteColumn: () => ReturnType;
      addRowAfter: () => ReturnType;
      deleteRow: () => ReturnType;
      deleteTable: () => ReturnType;
    };
  }
}

function sanitizeHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const LinkExtension = Mark.create({
  name: 'link',
  priority: 1000,
  inclusive: false,

  addAttributes() {
    return {
      href: {
        default: null,
      },
      target: {
        default: '_blank',
      },
      rel: {
        default: 'noopener noreferrer',
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'a[href]',
        getAttrs: (el) => {
          const href = (el as HTMLElement).getAttribute('href');
          if (!href) return false;
          return { href };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const href = typeof HTMLAttributes.href === 'string' ? sanitizeHref(HTMLAttributes.href) : '';
    return [
      'a',
      mergeAttributes(HTMLAttributes, {
        href,
        target: '_blank',
        rel: 'noopener noreferrer',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setLink:
        (attributes) =>
        ({ chain }) => {
          const href = sanitizeHref(attributes.href);
          if (!href) return false;
          return chain()
            .setMark(this.name, {
              href,
              target: attributes.target ?? '_blank',
              rel: 'noopener noreferrer',
            })
            .run();
        },
      unsetLink:
        () =>
        ({ chain }) =>
          chain().extendMarkRange(this.name).unsetMark(this.name).run(),
    };
  },
});

export const ImageExtension = Node.create({
  name: 'image',
  group: 'block',
  draggable: true,
  atom: true,

  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      title: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes, { class: 'doc-embedded-image' })];
  },

  addCommands() {
    return {
      setImage:
        (attributes) =>
        ({ commands }) => {
          const src = sanitizeHref(attributes.src);
          if (!src) return false;
          return commands.insertContent({
            type: this.name,
            attrs: {
              src,
              alt: attributes.alt ?? '',
              title: attributes.title ?? null,
            },
          });
        },
    };
  },
});

export const TableExtension = Node.create({
  name: 'table',
  content: 'tableRow+',
  isolating: true,
  group: 'block',

  extendNodeSchema(extension) {
    if (extension.name === 'table') return { tableRole: 'table' };
    if (extension.name === 'tableRow') return { tableRole: 'row' };
    if (extension.name === 'tableCell') return { tableRole: 'cell' };
    if (extension.name === 'tableHeader') return { tableRole: 'header_cell' };
    return {};
  },

  parseHTML() {
    return [{ tag: 'table' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      { class: 'doc-table-wrapper' },
      ['table', mergeAttributes(HTMLAttributes), ['tbody', 0]],
    ];
  },

  addProseMirrorPlugins() {
    return [columnResizing({}), tableEditing()];
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => goToNextCell(1)(this.editor.state, this.editor.view.dispatch),
      'Shift-Tab': () => goToNextCell(-1)(this.editor.state, this.editor.view.dispatch),
    };
  },

  addCommands() {
    return {
      insertTable:
        ({ rows = 3, cols = 3, withHeaderRow = true } = {}) =>
        ({ state, dispatch }) => {
          const { schema } = state;
          const tableType = schema.nodes.table;
          const rowType = schema.nodes.tableRow;
          const headerType = schema.nodes.tableHeader;
          const cellType = schema.nodes.tableCell;
          const paragraphType = schema.nodes.paragraph;
          if (!tableType || !rowType || !cellType || !paragraphType) return false;

          const rowNodes = [];
          for (let r = 0; r < rows; r++) {
            const cells = [];
            for (let c = 0; c < cols; c++) {
              const type = r === 0 && withHeaderRow && headerType ? headerType : cellType;
              cells.push(type.createAndFill(null, paragraphType.create())!);
            }
            rowNodes.push(rowType.createChecked(null, cells));
          }
          const tableNode = tableType.createChecked(null, rowNodes);

          if (dispatch) {
            const insertPos = state.selection.from;
            const tr = state.tr.replaceSelectionWith(tableNode);
            const firstCellPos = Math.min(insertPos + 3, tr.doc.content.size - 1);
            tr.setSelection(TextSelection.near(tr.doc.resolve(firstCellPos)));
            dispatch(tr.scrollIntoView());
          }
          return true;
        },
      addColumnAfter:
        () =>
        ({ state, dispatch }) =>
          isInTable(state) ? addColumnAfter(state, dispatch) : false,
      deleteColumn:
        () =>
        ({ state, dispatch }) =>
          isInTable(state) ? deleteColumn(state, dispatch) : false,
      addRowAfter:
        () =>
        ({ state, dispatch }) =>
          isInTable(state) ? addRowAfter(state, dispatch) : false,
      deleteRow:
        () =>
        ({ state, dispatch }) =>
          isInTable(state) ? deleteRow(state, dispatch) : false,
      deleteTable:
        () =>
        ({ state, dispatch }) =>
          isInTable(state) ? deleteTable(state, dispatch) : false,
    };
  },
});

export const TableRowExtension = Node.create({
  name: 'tableRow',
  content: '(tableCell | tableHeader)*',

  parseHTML() {
    return [{ tag: 'tr' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['tr', mergeAttributes(HTMLAttributes), 0];
  },
});

const cellAttrs = {
  colspan: { default: 1 },
  rowspan: { default: 1 },
  colwidth: {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const colwidth = element.getAttribute('colwidth');
      return colwidth ? colwidth.split(',').map((item) => parseInt(item, 10)) : null;
    },
    renderHTML: (attributes: { colwidth?: number[] | null }) =>
      attributes.colwidth ? { colwidth: attributes.colwidth.join(',') } : {},
  },
};

export const TableCellExtension = Node.create({
  name: 'tableCell',
  content: 'block+',
  isolating: true,

  addAttributes() {
    return cellAttrs;
  },

  parseHTML() {
    return [{ tag: 'td' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['td', mergeAttributes(HTMLAttributes), 0];
  },
});

export const TableHeaderExtension = Node.create({
  name: 'tableHeader',
  content: 'block+',
  isolating: true,

  addAttributes() {
    return cellAttrs;
  },

  parseHTML() {
    return [{ tag: 'th' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['th', mergeAttributes(HTMLAttributes), 0];
  },
});

export { isInTable };
