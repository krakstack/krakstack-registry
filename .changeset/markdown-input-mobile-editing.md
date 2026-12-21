---
"@krak-stack/registry": patch
---

Improve mobile editing in the React and Effect UI HTML Markdown Input source components. Return continues lists, Backspace at the start of an item removes its marker without merging the text into another item, and Left Arrow skips task checkboxes. The selection toolbar stays near the selected text while scrolling. Replacing the document also clears its editing history so WebKit cannot replay edits from the previous document.
