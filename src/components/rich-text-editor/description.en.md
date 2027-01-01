# Rich Text Editor

Write directly in the document. Select words to format them, add links, or insert variables. Paragraphs, headings, native lists and nested lists share the same Tiptap editing surface.

The component uses the MIT-licensed Tiptap editor and its standard StarterKit with KrakStack styling. `value` and `onChange` use **native Tiptap `JSONContent`**, exactly the format returned by `editor.getJSON()`. There is no KrakStack document envelope, `version`, `blocks`, or custom block grammar. No paid extensions or hosted services are required.

Model and schema helpers are available from `@krak-stack/registry/rich-text/model` and `@krak-stack/registry/rich-text/schema`.

## Interface

In Effect UI HTML, handle `onEmit.Changed` and pass the new `value` back to the editor. `contentStyle`, `onReady`, and the static `RichTextContent` helper remain React APIs.

Both renderers accept `toolbar` and `extensions` callbacks. Pass them as React props or alongside `props` in Effect UI HTML. Keep callbacks stable across renders. Append `{ id, label, icon, command }` to the default toolbar to run a native Tiptap command. A divider separates each group of custom actions from the preceding built-in controls.

| Prop                 | Purpose                                                            |
| -------------------- | ------------------------------------------------------------------ |
| `value`, `onChange`  | Controlled native Tiptap `JSONContent`; update immediately         |
| `label`              | Accessible name of the editing surface                             |
| `variables`          | Allowed keys, translated labels, value types and sample values     |
| `compact`            | Show formatting beside selected text or an empty paragraph         |
| `disabled`           | Read-only editing surface and disabled toolbar                     |
| `locale`, `messages` | Provider locale, English/French defaults and label overrides       |
| `className`          | Outer editor styling                                               |
| `classes`            | Replace shared classes for the root, surface, toolbar or link form |
| `contentStyle`       | Editing-surface styles, separate from the toolbar's app theme      |
| `maxLength`          | Maximum serialized text length, including variable tokens          |
| `extensions`         | Compose default Tiptap extensions or pass a replacement array      |
| `toolbar`            | Compose the default toolbar groups and custom actions              |
| `onReady`            | Receives the underlying Tiptap editor instance                     |

`RichTextDocument` from `schema.ts` validates Tiptap JSON without translating it into another format. `richTextFromString` and `emptyRichText` create native Tiptap documents. `richTextPlainText(value, values)` uses Tiptap's serializer with resolved variable values or readable `{{key}}` tokens. `RichTextContent` uses Tiptap's static React renderer.

## Compatibility

The old `{ version: 1, blocks: [...] }` format is no longer accepted by this component. Existing stored content must be converted before adopting this API; it is never silently rewritten. There is no automatic migration framework. Frozen old-format support exists only inside the deprecated canvas Email Editor. New integrations should persist native Tiptap JSON directly.

## Editing behavior

Variables use Tiptap's official Mention extension: `{ type: "mention", attrs: { id: "firstName", label: "First name" } }`. They are atomic, non-editable chips. Bold, italic and underline apply to the selection or subsequent typing. Links accept HTTP, HTTPS, mailto, paths like `/docs`, and fragments like `#details`.

The toolbar groups history, inline formatting, block formatting, and list indentation. Block formatting includes Heading 1–3, bulleted, numbered and task lists, quotes, code blocks, and dividers. Compact mode shows these controls in a floating menu instead of a fixed toolbar.

At the start of a paragraph, type `-` then Space for a bulleted list, `1.` then Space for a numbered list, or `- []` then Space for a task list. Inside a list, `-` or `1.` followed by Space at the start of an item changes only that item. After an automatic number, type `[]` then Space to turn just that item into a task.

Paste Markdown into the default editor to insert headings, formatted text, lists, and code blocks. Both `- [ ] Task` and `[ ] Task` paste as editable checkboxes; use `[x]` for completed tasks. Use your browser’s paste-as-plain-text shortcut to keep the Markdown syntax as text.

Undo/redo uses Tiptap's local history with a depth of 100 grouped editing events. Use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Controlled value echoes preserve history; external document replacements reset it. The host owns saving, unsaved changes, collaboration and conflict resolution.

Tiptap handles clipboard parsing, selection, composition, lists, keyboard shortcuts and history. Rich clipboard content is limited by the installed extensions. No custom DOM editing or JSON conversion layer runs between the editor and the host.

## Accessibility and safety

The editing surface is a labelled multiline textbox. Toolbar buttons have localized accessible names and never submit forms. The component does not execute user expressions or retain arbitrary DOM attributes. No `execCommand` is used. Editor initialization is deferred until the client mounts for SSR compatibility.

The [Email Composer](/en/docs/email-composer) reuses this writing surface with React Email's extensions and email-ready HTML/plain-text export. The older [canvas Email Editor](/en/docs/email-editor) is deprecated.
