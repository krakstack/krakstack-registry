# Markdown Input (Deprecated)

> **Deprecated.** Use [Rich Text Editor](/en/docs/rich-text-editor) for new integrations. It uses native Tiptap JSON as its controlled value; Markdown Input uses a Markdown string.

Edit formatted text directly in React or Effect UI HTML. Pass the current Markdown string as `value`. Update it through `onChange` in React or the `Changed` event in Effect UI HTML. Store that string wherever your application stores the document.

## Editing

The editor supports headings, quotes, dividers, fenced code blocks, links, ordered and unordered lists, and task lists. Select text to open the formatting toolbar for bold, italic, strikethrough, inline code, and links. Copying a selection preserves its formatting as Markdown. Paste supported Markdown to format it automatically, or paste a list from a web page to keep its list structure and checkboxes. Unsupported Markdown and text pasted into code stay literal. Undo and redo use the browser’s editing history.

Use the main toolbar for undo and redo, paragraph text, headings H1–H3, lists, task lists, quotes, fenced code blocks, and dividers.

Press Tab to nest a list item under the previous item, or Shift+Tab to move it up one level. The toolbar’s **Indent list item** and **Outdent list item** buttons do the same. Select adjacent items in the same list to move them together. When an item can’t move, Tab and Shift+Tab move focus as usual.

### Typing shortcuts

Type `---` on an empty line to insert a divider immediately. For the other shortcuts, type the marker at the start of a paragraph followed by a space. The code block and divider shortcuts require an empty paragraph.

| Marker                          | Result              |
| ------------------------------- | ------------------- |
| `#` through `######`            | Heading, levels 1–6 |
| `-`, `*`, or `+`                | Bulleted list       |
| `1.` or `1)`                    | Numbered list       |
| `- [ ]`, `- []`, `[ ]`, or `[]` | Unchecked task      |
| `- [x]` or `[x]`                | Checked task        |
| `>`                             | Quote               |
| ` ``` `                         | Fenced code block   |
| `---`, `***`, or `___`          | Divider             |

Task shortcuts save as standard Markdown task syntax. Undo restores the typed marker.

Type `/` in an empty paragraph to insert a block. Start typing its name to filter the menu, then choose it with the mouse or use the arrow keys and Enter. Escape closes the menu.

Markdown outside this subset, including tables, images, and custom directives, appears in a read-only view. The editor leaves the original value intact. Supported Markdown may use different delimiters or spacing after an edit.

## Editing features

Omit `features` for the full editor. To choose a layout, pass `features: { toolbar: false }` for a compact editor with selection tools, or `features: { selectionToolbar: false }` to keep only the main toolbar. Both layouts keep the `/` menu.

Use `toolbar: { history: false }` to hide a group. The other groups are `headings`, `inline`, and `blocks`. Set `slashMenu`, `shortcuts`, `variables`, or `codeLanguage` to `false` to hide the `/` menu, turn off Markdown typing shortcuts, hide variable insertion, or hide the code language picker.

Set `formats: { heading1: false, quote: false }` to remove individual formatting actions from the toolbars, menus, and shortcuts. Existing Markdown with those formats stays editable and keeps its formatting.

## Code languages

Use **Code language** at the top of a fenced code block to change its language. The selection is saved in the Markdown fence. The editor and the Markdown renderer use the same syntax highlighter.

Pass `codeLanguages: ["ts", "python"]` to replace the default choices. `plaintext` remains available, and opening a document preserves any language already saved in its fences.

## Template variables

Pass `variables` as a list of `{ key, label }` objects. **Insert variable** in the main or selection toolbar opens a picker for variables. The `/` menu in an empty paragraph offers both variables and block actions. Type a label or key to filter the options. Choosing a variable inserts literal Markdown text such as `{{first_name}}`.

To display a filled template, pass an Effect `Markdown.Document` and a map of values to `resolveMarkdownVariables` before rendering. Values display as text, including any Markdown punctuation they contain. Missing values, code, and link destinations stay literal.
