---
"@krak-stack/registry": patch
---

Match Markdown Input's toolbar order, dividers, heading controls, and block formatting, with a labeled variable button. The `compact` prop shows the same controls in a floating menu beside selected text or an empty paragraph.

Both renderers share the Effect UI editor model and Tiptap engine. The `classes` prop also supports `root` and `surface` overrides.

Paste Markdown into the default editor, including task lines such as `[ ] Task` and `[x] Done`. Tasks retain their checked state when copied, including when pasting from Notion. The Link button now opens a dropdown for editing or removing the link.
