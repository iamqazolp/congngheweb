import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import {
  ImageExtension,
  LinkExtension,
  TableCellExtension,
  TableExtension,
  TableHeaderExtension,
  TableRowExtension,
} from './extensions';

/** Everything a text document can contain. Shared by the editor and the file importer. */
export const contentExtensions = [
  StarterKit.configure({ history: false }),
  Underline,
  Highlight.configure({ multicolor: false }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TaskList,
  TaskItem.configure({ nested: true }),
  LinkExtension,
  ImageExtension,
  TableExtension,
  TableRowExtension,
  TableHeaderExtension,
  TableCellExtension,
];
