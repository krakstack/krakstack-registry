import { tokenize, type HighlightTokenClass } from "@tanstack/highlight";
import { themeTokenClasses } from "@tanstack/highlight/theme";
import { githubDarkTheme } from "@tanstack/highlight/themes/github-dark";
import { githubLightTheme } from "@tanstack/highlight/themes/github-light";
import { Effect, Option, Schema, Stream } from "effect";
import { Html, HtmlServer, Markdown } from "effect/ui/html";
import {
  MarkdownInputMessage as Message,
  formatEnabled,
  headingFormats,
  selectionToolbarEnabled,
  toolbarVariableMenuEnabled,
  markdownMenuKey,
  type MarkdownSurfaceEdit,
} from "./index";
import { markdownInputClasses } from "./classes";
import type {
  MarkdownFormat,
  MarkdownInputFeatures,
  MarkdownSurfaceAction,
  MarkdownSurfaceArgs,
  MarkdownToolbar,
  MarkdownTools,
  slashFormats,
} from "./schema";
import {
  parseEditorMarkdown,
  serializeBlocks,
  taskItemCheckbox,
} from "./markdown";
import { readBlockShortcut, readTaskMarker } from "./shortcuts";

const highlightName = (token: string) => `krakstack-markdown-${token}`;
const editorCodeSelector = "[data-slot=markdown-input] [role=textbox] pre";
const tokenColors = (
  selector: string,
  token: (typeof themeTokenClasses)[number],
) =>
  `${selector}{color:${githubLightTheme.tokens[token]}} .dark ${selector}{color:${githubDarkTheme.tokens[token]}}`;
const editorHighlightCss = [
  tokenColors(editorCodeSelector, "token"),
  ...themeTokenClasses.map((token) =>
    tokenColors(
      `${editorCodeSelector}::highlight(${highlightName(token)})`,
      token,
    ),
  ),
].join("\n");

const codeHighlightRanges = (block: HTMLPreElement) => {
  const document = block.ownerDocument;
  const source = block.innerText;
  const spans: { text: Text; start: number; end: number }[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let offset = 0;
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!(text instanceof Text) || !text.length) continue;
    // innerText also includes line breaks from BRs and block boundaries.
    const start = source.indexOf(text.data, offset);
    if (start < 0) return [];
    offset = start + text.length;
    spans.push({ text, start, end: offset });
  }

  const ranges: { token: HighlightTokenClass; range: Range }[] = [];
  let index = 0;
  offset = 0;
  for (const { className, value } of tokenize(source, {
    lang: block.dataset.language,
  }).tokens) {
    const start = offset;
    offset += value.length;
    if (!className) continue;
    while (spans[index] && spans[index].end <= start) index++;
    const first = spans[index];
    if (!first || first.start >= offset) continue;
    while (spans[index + 1] && spans[index + 1].start < offset) index++;
    const last = spans[index];
    const range = document.createRange();
    range.setStart(first.text, Math.max(0, start - first.start));
    range.setEnd(last.text, Math.min(last.text.length, offset - last.start));
    ranges.push({ token: className, range });
  }
  return ranges;
};

export const showMarkdownPopover = (element: HTMLElement | null) => {
  if (element?.showPopover && !element.matches(":popover-open"))
    element.showPopover();
};

export const markdownInputViews = <Msg>(
  taskLabel: string,
): Partial<Markdown.Views<Msg>> => ({
  // A read-only document can contain images. Display their descriptions without
  // loading remote resources merely because someone opened the editor.
  Image: (h, { alt }) => h.text(alt),
  CodeBlock: (h, { value, language, meta }) =>
    h.pre
      .attrs({
        "data-language": Option.getOrUndefined(language),
        "data-meta": Option.getOrUndefined(meta),
      })
      .children(h.code.children(value)),
  ThematicBreak: (h) => h.hr.attr("contenteditable", "false"),
  ListItem: (h, { checked }, children) =>
    h.li.children(
      Option.isSome(checked) &&
        h.input
          .class(markdownInputClasses.checkbox)
          .attrs({
            type: "checkbox",
            contenteditable: "false",
            "data-markdown-task": "",
            "aria-label": taskLabel,
          })
          .disabled(true)
          .checked(checked.value),
      children,
    ),
});

const EditorDocument = Html.component({
  name: "MarkdownInputDocument",
  props: Schema.Struct({
    document: Markdown.Document,
    taskLabel: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: () => null,
  view: (h) =>
    h.div.children(
      Markdown.viewBlocks<never>(h, h.props.document, {
        views: markdownInputViews(h.props.taskLabel),
      }),
    ),
});

const renderEditorDocument = (
  document: Document,
  markdown: Markdown.Document,
  taskLabel: string,
) =>
  HtmlServer.renderToHtml(
    EditorDocument,
    { document: markdown, taskLabel },
    { static: true },
  ).pipe(
    Effect.map(({ html }) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      const root = template.content.firstElementChild;
      // Simple list items need inline children for native editing and Return.
      for (const paragraph of root?.querySelectorAll("li > p") ?? []) {
        const item = paragraph.parentElement;
        // Markdown needs a paragraph on the task marker line before a heading.
        if (
          paragraph.textContent === "\u00a0" &&
          paragraph.previousElementSibling?.matches(
            "input[data-markdown-task]",
          ) &&
          paragraph.nextElementSibling?.matches(headings)
        ) {
          paragraph.remove();
          continue;
        }
        if (
          item &&
          Array.from(item.children).every(
            (child) =>
              child === paragraph ||
              child.matches("input[data-markdown-task],ul,ol"),
          )
        )
          paragraph.replaceWith(...paragraph.childNodes);
      }
      return root;
    }),
  );

const browserCommands = {
  bold: ["bold"],
  italic: ["italic"],
  paragraph: ["formatBlock", "p" as const],
  heading1: ["formatBlock", "h1" as const],
  heading2: ["formatBlock", "h2" as const],
  heading3: ["formatBlock", "h3" as const],
  bulletList: ["insertUnorderedList"],
  numberedList: ["insertOrderedList"],
  strike: ["strikeThrough"],
  quote: ["formatBlock", "blockquote" as const],
  codeBlock: ["formatBlock", "pre"],
  undo: ["undo"],
  redo: ["redo"],
} satisfies Record<
  Exclude<
    MarkdownFormat,
    "code" | "link" | "taskList" | "indentList" | "outdentList" | "divider"
  >,
  [command: string, argument?: string]
>;

const closest = (node: Node, selector: string) =>
  (node instanceof Element ? node : node.parentElement)?.closest(selector);

const selectRange = (selection: Selection, range: Range) => {
  selection.removeAllRanges();
  selection.addRange(range);
};

// Use a native edit to keep the replacement in the browser's undo history.
const replaceRange = (
  selection: Selection,
  range: Range,
  html: string,
  previous: Range,
) => {
  selectRange(selection, range);
  if (
    range.startContainer.ownerDocument?.execCommand("insertHTML", false, html)
  )
    return true;
  selectRange(selection, previous);
  return false;
};

const headingTags = ["h1", "h2", "h3", "h4", "h5", "h6"];
const headings = headingTags.join(",");
const formattedBlocks = `${headings},ul,ol,pre,blockquote,hr`;
const blockElements = `p,div,${formattedBlocks}`;

const blockBoundary = (node: ChildNode | undefined | null) =>
  !node || (node instanceof HTMLElement && node.matches(`br,${blockElements}`));

const emptySlashLine = (editor: HTMLDivElement, range: Range) => {
  if (!range.collapsed) return undefined;
  const caret = range.startContainer;
  const paragraph = closest(caret, "p,div");
  if (!paragraph || !editor.contains(paragraph)) return undefined;
  const formatted = closest(caret, `li,pre,blockquote,${headings}`);
  if (formatted && editor.contains(formatted)) return undefined;

  if (!paragraph.textContent && !paragraph.querySelector(blockElements))
    return paragraph;

  if (caret !== editor) return undefined;
  // Browsers sometimes leave a bare BR instead of creating a paragraph.
  const next = editor.childNodes[range.startOffset];
  const previous = editor.childNodes[range.startOffset - 1];
  return next instanceof HTMLBRElement && blockBoundary(previous)
    ? next
    : undefined;
};

const taskCheckbox = `<input type="checkbox" class="${markdownInputClasses.checkbox}" contenteditable="false" data-markdown-task>`;

const taskInput = (checked: boolean) =>
  checked ? taskCheckbox.replace(">", " checked>") : taskCheckbox;

const blockMarkup = {
  paragraph: "<p><br></p>",
  heading1: "<h1><br></h1>",
  heading2: "<h2><br></h2>",
  heading3: "<h3><br></h3>",
  bulletList: "<ul><li><br></li></ul>",
  numberedList: "<ol><li><br></li></ol>",
  quote: "<blockquote><br></blockquote>",
  codeBlock: "<pre><br></pre>",
  divider: '<hr contenteditable="false"><p><br></p>',
  taskList: `<ul><li>${taskCheckbox}<br></li></ul>`,
} satisfies Record<(typeof slashFormats)[number], string>;

const shortcutMarkup = (
  shortcut: NonNullable<ReturnType<typeof readBlockShortcut>>,
) => {
  switch (shortcut.format) {
    case "heading": {
      const tag = `h${shortcut.level}`;
      return `<${tag}><br></${tag}>`;
    }
    case "numberedList":
      return `<ol start="${shortcut.start}"><li><br></li></ol>`;
    case "taskList":
      return `<ul><li>${taskInput(shortcut.checked)}<br></li></ul>`;
    default:
      return blockMarkup[shortcut.format];
  }
};

const contentsOf = (element: Element) => {
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  return range;
};

const atDocumentEdge = (
  root: Node,
  node: Node,
  offset: number,
  end: boolean,
) => {
  const length = node instanceof Text ? node.length : node.childNodes.length;
  if (offset !== (end ? length : 0)) return false;
  for (
    let child = node;
    child !== root && child.parentNode;
    child = child.parentNode
  ) {
    if (end ? child.nextSibling : child.previousSibling) return false;
  }
  return true;
};

// Range cloning trims list children without updating the start number or
// including a task's checkbox when the range begins inside its text.
const restoreListStart = (
  fragment: ParentNode,
  position: Node,
  trimEmptyItem = false,
  liftAncestors = 0,
) => {
  const originals: Element[] = [];
  for (
    let item = closest(position, "li");
    item;
    item = item.parentElement?.closest("li")
  )
    originals.unshift(item);

  const restore = (parent: ParentNode, depth: number) => {
    const original = originals[depth];
    const list = original?.parentElement;
    const copy = parent.querySelector("ul,ol");
    const item = copy?.firstElementChild;
    if (!list || !copy || !item || list.tagName !== copy.tagName) return;
    restore(item, depth + 1);

    const empty =
      trimEmptyItem && !item.textContent && !item.querySelector("li,hr,pre");
    const lift = depth < liftAncestors;
    if (copy instanceof HTMLOListElement && list instanceof HTMLOListElement)
      copy.start =
        list.start +
        Array.from(list.children).indexOf(original) +
        Number(empty || lift);
    if (lift) {
      // The ancestor's label and checkbox stay before the converted item.
      item.querySelector(taskItemCheckbox)?.remove();
      copy.before(...item.childNodes);
    }
    if (empty || lift) {
      item.remove();
      if (!copy.firstElementChild) copy.remove();
    } else {
      const task = original.querySelector(taskItemCheckbox);
      if (task && !item.querySelector(taskItemCheckbox))
        item.prepend(task.cloneNode(true));
    }
  };
  if (originals.length) restore(fragment, 0);
};

const copyMarkdown = (editor: Element, range: Range) => {
  const document = editor.ownerDocument;
  const fragment = document.createElement("div");
  fragment.append(range.cloneContents());
  const startItem = closest(range.startContainer, "li");
  const partialItem =
    startItem &&
    startItem === closest(range.endContainer, "li") &&
    range.toString() !== startItem.textContent;
  let ancestor =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  while (ancestor && ancestor !== editor) {
    if (partialItem && ancestor === startItem) break;
    const wrapper = ancestor.cloneNode(false);
    while (fragment.firstChild) wrapper.appendChild(fragment.firstChild);
    fragment.appendChild(wrapper);
    ancestor = ancestor.parentElement;
  }
  if (!partialItem) restoreListStart(fragment, range.startContainer);
  return serializeBlocks(fragment);
};

const clipboardListMarkdown = (document: Document, html: string) => {
  const template = document.createElement("template");
  template.innerHTML = html;
  if (!template.content.querySelector("ul,ol")) return "";
  for (const node of template.content.querySelectorAll("script,style,template"))
    node.remove();
  for (const checkbox of template.content.querySelectorAll(
    "li > input[type=checkbox], li > :is(p,div) > input[type=checkbox]",
  ))
    checkbox.setAttribute("data-markdown-task", "");
  const root = template.content.ownerDocument.createElement("div");
  root.append(template.content);
  return serializeBlocks(root);
};

const inlineBlock = `p,div,li,blockquote,pre,${headings}`;

const insertHardBreak = (
  editor: HTMLDivElement,
  selection: Selection | null,
) => {
  if (!selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  const block = closest(range.startContainer, inlineBlock);
  if (
    !(block instanceof HTMLElement) ||
    !editor.contains(block) ||
    closest(range.endContainer, inlineBlock) !== block ||
    closest(range.startContainer, "code,pre") ||
    closest(range.endContainer, "code,pre")
  )
    return false;

  // In whitespace-preserving content, the native command inserts a text
  // newline. Ask it for a BR so Markdown can distinguish the hard break
  // from text whitespace, while keeping the caret and undo in the browser.
  const style = block.getAttribute("style");
  block.style.setProperty("white-space", "normal", "important");
  try {
    return editor.ownerDocument.execCommand("insertLineBreak");
  } finally {
    if (style === null) block.removeAttribute("style");
    else block.setAttribute("style", style);
  }
};

const inlineRunContents = (block: Element, position: Node) => {
  const range = block.ownerDocument.createRange();
  let child = position;
  while (child.parentNode && child.parentNode !== block)
    child = child.parentNode;
  let first = child;
  let last = child;
  while (first.previousSibling && !blockBoundary(first.previousSibling))
    first = first.previousSibling;
  while (last.nextSibling && !blockBoundary(last.nextSibling))
    last = last.nextSibling;
  range.setStartBefore(first);
  range.setEndAfter(last);
  return range;
};

const mergeWithHeading = (
  editor: HTMLDivElement,
  selection: Selection | null,
) => {
  if (!selection?.rangeCount || !selection.isCollapsed) return false;
  const caret = selection.getRangeAt(0);
  const paragraph = closest(caret.startContainer, "p,div");
  const heading = paragraph?.previousElementSibling;
  if (
    !paragraph ||
    paragraph.parentElement !== editor ||
    !heading ||
    !headingTags.includes(heading.localName) ||
    paragraph.querySelector(blockElements)
  )
    return false;

  const leading = caret.cloneRange();
  leading.setStart(paragraph, 0);
  if (leading.toString() || leading.cloneContents().querySelector("br"))
    return false;

  const document = editor.ownerDocument;
  const merged = document.createElement(heading.localName);
  if (heading.textContent)
    merged.append(
      ...Array.from(heading.childNodes, (child) => child.cloneNode(true)),
    );
  const joinOffset = merged.textContent.length;
  merged.append(
    ...Array.from(paragraph.childNodes, (child) => child.cloneNode(true)),
  );

  // Keep the selection endpoint inside the paragraph so native insertion
  // cannot put the replacement into an adjacent list.
  const replacement = document.createRange();
  replacement.setStart(heading, 0);
  replacement.setEnd(paragraph, paragraph.childNodes.length);
  if (!replaceRange(selection, replacement, merged.outerHTML, caret))
    return false;

  const inserted =
    selection.anchorNode && closest(selection.anchorNode, merged.localName);
  if (inserted) {
    const walker = document.createTreeWalker(inserted, NodeFilter.SHOW_TEXT);
    let offset = joinOffset;
    for (
      let child = walker.nextNode();
      child instanceof Text;
      child = walker.nextNode()
    ) {
      if (offset <= child.length) {
        selection.collapse(child, offset);
        break;
      }
      offset -= child.length;
    }
  }
  return true;
};

const insertBlockShortcut = (
  editor: HTMLDivElement,
  selection: Selection | null,
  features: MarkdownInputFeatures | undefined,
  typed: string,
) => {
  if (!selection?.rangeCount || !selection.isCollapsed) return false;
  const caret = selection.getRangeAt(0);
  const position = caret.startContainer;
  const paragraph = closest(position, "p,div");
  const formatted = closest(position, `li,pre,code,blockquote,${headings}`);
  if (
    !paragraph ||
    !editor.contains(paragraph) ||
    (formatted && editor.contains(formatted))
  )
    return false;

  const document = editor.ownerDocument;
  const contents =
    position === editor
      ? emptySlashLine(editor, caret) && caret.cloneRange()
      : paragraph === editor
        ? inlineRunContents(editor, position)
        : contentsOf(paragraph);
  if (!contents) return false;
  const marker = contents.cloneRange();
  marker.setEnd(position, caret.startOffset);
  const space = typed.endsWith(" ");
  const value =
    marker.toString().replaceAll("\u00a0", " ") +
    (space ? typed.slice(0, -1) : typed);
  if (!space && value !== "---") return false;
  const shortcut = readBlockShortcut(value);
  if (!shortcut) return false;
  const format =
    shortcut.format === "heading"
      ? headingFormats[shortcut.level - 1]
      : shortcut.format;
  if (format && !formatEnabled(features, format)) return false;
  let markup = shortcutMarkup(shortcut);
  let replaced = marker;
  let caretTarget: string | undefined;
  const tail = contents.cloneRange();
  tail.setStart(position, caret.startOffset);
  if (tail.toString()) {
    if (shortcut.format === "divider" || shortcut.format === "codeBlock")
      return false;
    const template = document.createElement("template");
    template.innerHTML = markup;
    const block = template.content.firstElementChild;
    if (!block) return false;
    const target = block.querySelector("li") ?? block;
    target.querySelector("br")?.remove();
    target.append(tail.cloneContents());
    markup = block.outerHTML;
    replaced = contents;
    caretTarget = target.localName;
  }

  // Replace the marker and the existing paragraph in one undoable operation.
  if (!replaceRange(selection, replaced, markup, caret)) return false;
  if (caretTarget && selection.anchorNode) {
    const target = closest(selection.anchorNode, caretTarget);
    if (target && editor.contains(target))
      selection.collapse(target, shortcut.format === "taskList" ? 1 : 0);
  }
  return true;
};

const taskTextStart = (task: Element) => {
  const caret = task.ownerDocument.createRange();
  caret.setStartAfter(task);
  caret.collapse(true);
  return caret;
};

const placeTaskCaret = (selection: Selection, task: Element) => {
  const line = task.parentElement;
  if (!line) return;
  // Some engines already add a caret filler to a checkbox-only item.
  if (line.childNodes.length === 1)
    line.append(task.ownerDocument.createElement("br"));
  selectRange(selection, taskTextStart(task));
};

const taskAtCaret = (editor: HTMLDivElement, selection: Selection) => {
  const { anchorNode } = selection;
  if (!anchorNode || !selection.isCollapsed) return;
  const item = closest(anchorNode, "li");
  if (!item || !editor.contains(item)) return;
  const task = item.querySelector(taskItemCheckbox);
  const line = task?.parentElement;
  if (!task || !line?.contains(anchorNode)) return;
  if (!task.previousSibling) return task;
  // Only treat a leading checkbox as a marker, not an input after text.
  const before = contentsOf(line);
  before.setEndBefore(task);
  if (before.toString() || before.cloneContents().querySelector("br")) return;
  return task;
};

const movePastTaskMarker = (
  editor: HTMLDivElement,
  selection: Selection,
  key: string,
) => {
  const task = taskAtCaret(editor, selection);
  const { anchorNode, anchorOffset } = selection;
  if (!task || !anchorNode) return false;
  const rtl =
    editor.ownerDocument.defaultView?.getComputedStyle(task).direction ===
    "rtl";
  if (key !== (rtl ? "ArrowRight" : "ArrowLeft")) return false;

  const start = taskTextStart(task);
  if (start.comparePoint(anchorNode, anchorOffset) > 0) {
    start.setEnd(anchorNode, anchorOffset);
    if (
      start.toString() ||
      start.cloneContents().querySelector(`br,${blockElements}`)
    )
      return false;
  }

  // Starting before the marker lets native character movement find the
  // preceding editable position without stopping on either side of the input.
  const before = task.ownerDocument.createRange();
  before.setStartBefore(task);
  before.collapse(true);
  selectRange(selection, before.cloneRange());
  selection.modify("move", rtl ? "right" : "left", "character");
  if (
    !selection.anchorNode ||
    !editor.contains(selection.anchorNode) ||
    (selection.anchorNode === before.startContainer &&
      selection.anchorOffset === before.startOffset)
  )
    placeTaskCaret(selection, task);
  return true;
};

const matchTask = (editor: HTMLDivElement, selection: Selection | null) => {
  const text = selection?.anchorNode;
  if (!(text instanceof Text) || !selection?.isCollapsed) return false;
  const item = closest(text, "li");
  if (!item || !editor.contains(item) || item.querySelector(taskItemCheckbox))
    return false;
  const offset = selection.anchorOffset;
  const marker = contentsOf(item);
  marker.setEnd(text, offset);
  const checked = readTaskMarker(marker.toString());
  if (checked === undefined) return false;
  const tail = contentsOf(item);
  tail.setStart(text, offset);
  const emptyTail =
    !tail.toString() && !tail.cloneContents().querySelector("ul,ol,hr,input");
  if (emptyTail) marker.setEnd(item, item.childNodes.length);
  selectRange(selection, marker);
  if (
    editor.ownerDocument.execCommand("insertHTML", false, taskInput(checked))
  ) {
    const task = item.querySelector(taskItemCheckbox);
    if (task) placeTaskCaret(selection, task);
    return true;
  }
  selection.collapse(text, offset);
  return false;
};

const wrapParagraphInList = (
  editor: HTMLDivElement,
  selection: Selection,
  format: "bulletList" | "numberedList" | "taskList",
) => {
  const document = editor.ownerDocument;
  if (!selection.rangeCount) return false;
  const caret = selection.getRangeAt(0);
  const paragraph = closest(caret.startContainer, "p");
  if (
    paragraph?.parentElement !== editor ||
    closest(caret.endContainer, "p") !== paragraph ||
    paragraph.querySelector(blockElements)
  )
    return false;
  const contents = contentsOf(paragraph);
  if (format !== "taskList") {
    // Let the browser preserve a text selection or a caret mid-paragraph.
    const tail = contents.cloneRange();
    tail.setStart(caret.endContainer, caret.endOffset);
    if (!caret.collapsed || tail.toString()) return false;
  }

  // Insert a complete list so the browser cannot wrap it in the old paragraph.
  const list = document.createElement(format === "numberedList" ? "ol" : "ul");
  const item = document.createElement("li");
  if (format === "taskList") item.innerHTML = taskCheckbox;
  item.append(contents.cloneContents());
  if (!item.textContent && !item.querySelector("br"))
    item.append(document.createElement("br"));
  list.append(item);
  if (!replaceRange(selection, contents, list.outerHTML, caret)) return false;
  const inserted = selection.anchorNode && closest(selection.anchorNode, "li");
  const task = inserted?.querySelector(taskItemCheckbox);
  if (task) placeTaskCaret(selection, task);
  return true;
};

const toggleTaskList = (editor: HTMLDivElement, selection: Selection) => {
  const document = editor.ownerDocument;
  if (wrapParagraphInList(editor, selection, "taskList")) return;
  const selectedItem = () => {
    const item = selection.anchorNode && closest(selection.anchorNode, "li");
    return item && editor.contains(item) ? item : undefined;
  };
  if (!selectedItem()) document.execCommand("insertUnorderedList");
  const item = selectedItem();
  if (!item) return;

  const task = item.querySelector(taskItemCheckbox);
  if (task) {
    const range = document.createRange();
    range.selectNode(task);
    selectRange(selection, range);
    document.execCommand("delete");
  } else if (selection.rangeCount) {
    // Inserting at the item start alone can put the checkbox inside a mark.
    const contents = contentsOf(item);
    if (
      replaceRange(
        selection,
        contents,
        taskCheckbox + item.innerHTML,
        selection.getRangeAt(0),
      )
    ) {
      const inserted = item.querySelector(taskItemCheckbox);
      if (inserted) placeTaskCaret(selection, inserted);
    }
  }
};

const toggleTaskCheckbox = (
  editor: HTMLDivElement,
  task: HTMLInputElement,
  selection: Selection,
) => {
  const parent = task.parentElement;
  if (!parent) return false;
  const replacement = task.cloneNode();
  if (!(replacement instanceof HTMLInputElement)) return false;
  replacement.toggleAttribute("checked", !task.hasAttribute("checked"));

  const document = editor.ownerDocument;
  editor.focus({ preventScroll: true });
  const marker = document.createRange();
  marker.selectNode(task);
  selectRange(selection, marker);
  document.execCommand("insertHTML", false, replacement.outerHTML);
  if (editor.contains(task)) return false;

  parent
    .querySelector<HTMLInputElement>(":scope > input[data-markdown-task]")
    ?.focus({ preventScroll: true });
  return true;
};

type ListReturnResult = Extract<
  MarkdownSurfaceEdit,
  { _tag: "ListReturned" }
>["result"];

const continueList = (
  editor: HTMLDivElement,
  selection: Selection | null,
): ListReturnResult | undefined => {
  if (!selection?.rangeCount) return;
  const caret = selection.getRangeAt(0);
  const item = closest(caret.startContainer, "li");
  const list = item?.parentElement;
  const task = item?.querySelector(taskItemCheckbox);
  if (
    !item ||
    !list ||
    !editor.contains(item) ||
    !list.matches("ul,ol") ||
    closest(caret.endContainer, "li") !== item ||
    closest(caret.startContainer, "pre")?.closest("li") === item
  )
    return;
  if (
    caret.collapsed &&
    !item.textContent.trim() &&
    !item.querySelector("ul,ol") &&
    (parentListItem(list)
      ? changeListDepth(editor, selection, "outdentList")
      : exitEmptyListItem(editor, selection))
  )
    return "exited";

  // A native paragraph edit preserves nested content, inline marks, and undo.
  if (!task)
    return editor.ownerDocument.execCommand("insertParagraph")
      ? "continued"
      : undefined;
  if (caret.collapsed && !item.textContent.trim()) return;

  // Keep the replacement inside the current list. Selecting the list itself
  // lets the browser insert the fragment into a following list instead.
  const left = caret.cloneRange();
  left.setStart(item, 0);
  left.setEnd(caret.startContainer, caret.startOffset);
  const right = caret.cloneRange();
  right.setStart(caret.endContainer, caret.endOffset);
  right.setEnd(item, item.childNodes.length);
  const before = editor.ownerDocument.createElement("li");
  const after = editor.ownerDocument.createElement("li");
  before.append(left.cloneContents());
  after.append(right.cloneContents());
  after.querySelector(taskItemCheckbox)?.remove();
  if (!before.querySelector(taskItemCheckbox)) before.prepend(task.cloneNode());
  after.insertAdjacentHTML("afterbegin", taskCheckbox);
  const itemIndex = Array.from(list.children).indexOf(item);
  const fragment = editor.ownerDocument.createElement(list.localName);
  fragment.append(before, after);

  if (!replaceRange(selection, contentsOf(item), fragment.outerHTML, caret))
    return;
  const next = list.children[itemIndex + 1];
  const nextTask = next?.querySelector(taskItemCheckbox);
  if (nextTask) placeTaskCaret(selection, nextTask);
  return "continued";
};

const exitEmptyListItem = (
  editor: HTMLDivElement,
  selection: Selection | null,
) => {
  if (!selection?.isCollapsed || !selection.anchorNode) return false;
  const item = closest(selection.anchorNode, "li");
  const list = item?.parentElement;
  if (
    !item ||
    !list ||
    !editor.contains(list) ||
    item.textContent.trim() ||
    item.querySelector("ul,ol") ||
    list.closest("li")
  )
    return false;

  const document = editor.ownerDocument;
  const task = item.querySelector(taskItemCheckbox);
  if (task) {
    const caret = selection.getRangeAt(0);
    const range = document.createRange();
    range.selectNode(task);
    selectRange(selection, range);
    // Deleting the checkbox and leaving the list must be a single undo step.
    if (document.execCommand("insertParagraph")) return true;
    selectRange(selection, caret);
    return false;
  }
  return document.execCommand(
    list.tagName === "OL" ? "insertOrderedList" : "insertUnorderedList",
  );
};

const editBoundary = "data-markdown-edit-boundary";
const editedList = "data-markdown-edited-list";
const unlistedLine = "data-markdown-unlisted";
const clearEditBoundaries = (editor: HTMLDivElement) => {
  for (const boundary of editor.querySelectorAll(`[${editBoundary}]`))
    boundary.remove();
  for (const list of editor.querySelectorAll(`[${editedList}]`))
    list.removeAttribute(editedList);
};

// Gecko preserves the block structure without sentinels. Removing inserted
// sentinels there leaves native undo holding nodes that are no longer attached.
const needsEditBoundaries = (editor: HTMLDivElement) =>
  !editor.ownerDocument.defaultView?.navigator.userAgent.includes("Firefox/");

const replaceBlocks = (
  selection: Selection,
  range: Range,
  blocks: ReadonlyArray<ChildNode>,
  html: string,
  previous: Range,
) => {
  const originals = blocks.flatMap((element) =>
    element instanceof HTMLElement
      ? [
          {
            element,
            style: element.getAttribute("style"),
            editable: element.getAttribute("contenteditable"),
          },
        ]
      : [],
  );
  // Native editing treats these as whole objects for this undoable replacement.
  for (const { element } of originals) {
    element.setAttribute("contenteditable", "false");
    element.style.setProperty("display", "inline-block", "important");
  }
  try {
    return replaceRange(selection, range, html, previous);
  } finally {
    for (const { element, style, editable } of originals) {
      if (style === null) element.removeAttribute("style");
      else element.setAttribute("style", style);
      if (editable === null) element.removeAttribute("contenteditable");
      else element.setAttribute("contenteditable", editable);
    }
  }
};

const pasteBlocks = (
  editor: HTMLDivElement,
  selection: Selection,
  html: string,
  { trailingParagraph = false, liftListAncestors = 0 } = {},
) => {
  const caret = selection.getRangeAt(0);
  const needsBoundaries = needsEditBoundaries(editor);
  // Firefox adds its own caret break to an inserted empty paragraph.
  const content = trailingParagraph
    ? `${html}${needsBoundaries ? "<p><br></p>" : "<p></p>"}`
    : html;
  const blocks = Array.from(editor.childNodes).filter((child) =>
    caret.intersectsNode(child),
  );
  const first = blocks[0];
  const last = blocks.at(-1);
  if (!first || !last)
    return editor.ownerDocument.execCommand("insertHTML", false, content);

  const replacement = editor.ownerDocument.createRange();
  replacement.setStartBefore(first);
  replacement.setEndAfter(last);
  const before = replacement.cloneRange();
  before.setEnd(caret.startContainer, caret.startOffset);
  const after = replacement.cloneRange();
  after.setStart(caret.endContainer, caret.endOffset);
  const fragmentMarkup = (range: Range, suffix = false) => {
    const fragment = range.cloneContents();
    if (suffix) {
      const start = range.startContainer;
      const followingItem =
        start instanceof Element && start.matches("ul,ol")
          ? start.childNodes[range.startOffset]
          : undefined;
      restoreListStart(
        fragment,
        followingItem ?? start,
        !followingItem,
        liftListAncestors,
      );
    }
    if (!fragment.textContent && !fragment.querySelector("br,hr,pre,input"))
      return "";
    const container = editor.ownerDocument.createElement("div");
    container.append(fragment);
    return container.innerHTML;
  };
  const boundary = needsBoundaries ? `<hr ${editBoundary}>` : "";
  const prefix =
    first.contains(caret.startContainer) &&
    atDocumentEdge(first, caret.startContainer, caret.startOffset, false)
      ? ""
      : fragmentMarkup(before);
  const suffix =
    last.contains(caret.endContainer) &&
    atDocumentEdge(last, caret.endContainer, caret.endOffset, true)
      ? ""
      : fragmentMarkup(after, true);
  const inserted = replaceBlocks(
    selection,
    replacement,
    blocks,
    `${prefix}${boundary}${content}${boundary}${suffix}`,
    caret,
  );
  if (inserted) {
    const boundaries = editor.querySelectorAll(`[${editBoundary}]`);
    const end = boundaries.item(boundaries.length - 1);
    if (
      trailingParagraph &&
      end?.previousSibling instanceof HTMLParagraphElement
    )
      selection.collapse(end.previousSibling, 0);
    else if (end?.parentNode)
      selection.collapse(
        end.parentNode,
        Array.from(end.parentNode.childNodes).indexOf(end),
      );
    clearEditBoundaries(editor);
  }
  return inserted;
};

const outermostList = (editor: HTMLDivElement, list: HTMLElement) => {
  let outer = list;
  for (
    let ancestor = outer.parentElement?.closest("ul,ol");
    ancestor instanceof HTMLElement && editor.contains(ancestor);
    ancestor = ancestor.parentElement?.closest("ul,ol")
  )
    outer = ancestor;
  return outer;
};

const adjacentBlocks = (block: HTMLElement, selector: string) => {
  const blocks = [block];
  for (
    let sibling = block.previousSibling;
    sibling instanceof HTMLElement && sibling.matches(selector);
    sibling = sibling.previousSibling
  )
    blocks.unshift(sibling);
  for (
    let sibling = block.nextSibling;
    sibling instanceof HTMLElement && sibling.matches(selector);
    sibling = sibling.nextSibling
  )
    blocks.push(sibling);
  return blocks;
};

const editorBlock = (editor: HTMLDivElement, descendant: HTMLElement) => {
  let block = descendant;
  while (block.parentElement && block.parentElement !== editor)
    block = block.parentElement;
  return block;
};

type ListDepthFormat = "indentList" | "outdentList";

const selectedListItems = (editor: HTMLDivElement, range: Range) => {
  const itemAt = (container: Node, offset: number, end: boolean) => {
    if (!range.collapsed && container instanceof Element) {
      const child = container.childNodes[end ? offset - 1 : offset];
      if (child instanceof Element) {
        if (container.matches("ul,ol") && child.matches("li")) return child;
        if (container === editor && child.matches("ul,ol"))
          return end ? child.lastElementChild : child.firstElementChild;
      }
    }
    return closest(container, "li");
  };
  const first = itemAt(range.startContainer, range.startOffset, false);
  const last = itemAt(range.endContainer, range.endOffset, true);
  const list = first?.parentElement;
  const endList = last?.parentElement;
  if (
    !first ||
    !last ||
    !endList ||
    !list?.matches("ul,ol") ||
    !editor.contains(list) ||
    closest(range.startContainer, "pre") ||
    closest(range.endContainer, "pre")
  )
    return undefined;
  const siblings = list.matches("ul") ? adjacentBlocks(list, "ul") : [list];
  const endIndex = siblings.indexOf(endList);
  if (endIndex < siblings.indexOf(list)) return undefined;
  return {
    first,
    last,
    list,
    endList,
    selectedLists: siblings.slice(siblings.indexOf(list), endIndex + 1),
    firstIndex: Array.from(list.children).indexOf(first),
    lastIndex: Array.from(endList.children).indexOf(last),
  };
};

const listSelectionItems = (
  lists: ReadonlyArray<Element>,
  firstIndex: number,
  lastIndex: number,
) =>
  lists.flatMap((list, index) =>
    Array.from(list.children).slice(
      index === 0 ? firstIndex : 0,
      index === lists.length - 1 ? lastIndex + 1 : undefined,
    ),
  );

const parentListItem = (list: Element) => {
  const parent = list.parentElement;
  return parent?.matches("li") && parent.parentElement?.matches("ul,ol")
    ? parent
    : undefined;
};

const previousListItem = (item: Element) => {
  const list = item.parentElement;
  const previousList = list?.previousElementSibling;
  const previous =
    item.previousElementSibling ??
    (list?.matches("ul") && previousList?.matches("ul")
      ? previousList.lastElementChild
      : null);
  return previous?.matches("li") ? previous : undefined;
};

const nodePath = (root: Node, child: Node) => {
  const path: number[] = [];
  for (
    let node = child;
    node !== root && node.parentNode;
    node = node.parentNode
  )
    path.unshift(
      Array.from(node.parentNode.childNodes).findIndex(
        (child) => child === node,
      ),
    );
  return path;
};

const nodeAtPath = (root: Node, path: readonly number[]) =>
  path.reduce<Node>((node, index) => node.childNodes[index] ?? node, root);

const replaceEditedList = (
  editor: HTMLDivElement,
  selection: Selection,
  lists: ReadonlyArray<HTMLElement>,
  fragment: HTMLElement,
  caret: Range,
  from: { node: Node; offset: number },
  to: { node: Node; offset: number },
) => {
  const roots = Array.from(fragment.children);
  const firstRoot = roots.find((root) => root.contains(from.node));
  const lastRoot = roots.find((root) => root.contains(to.node));
  if (!firstRoot || !lastRoot) return false;
  const startPath = nodePath(firstRoot, from.node);
  const endPath = nodePath(lastRoot, to.node);
  const backward =
    selection.anchorNode === caret.endContainer &&
    selection.anchorOffset === caret.endOffset;
  firstRoot.setAttribute(editedList, "start");
  if (lastRoot !== firstRoot) lastRoot.setAttribute(editedList, "end");
  const replacement = editor.ownerDocument.createRange();
  replacement.setStartBefore(lists[0]);
  replacement.setEndAfter(lists[lists.length - 1]);
  const boundary = needsEditBoundaries(editor) ? `<hr ${editBoundary}>` : "";
  if (
    !replaceBlocks(
      selection,
      replacement,
      lists,
      `${boundary}${fragment.innerHTML}${boundary}`,
      caret,
    )
  )
    return false;
  const firstInserted = editor.querySelector(`[${editedList}="start"]`);
  const lastInserted =
    firstRoot === lastRoot
      ? firstInserted
      : editor.querySelector(`[${editedList}="end"]`);
  if (firstInserted && lastInserted) {
    const start = nodeAtPath(firstInserted, startPath);
    const end = nodeAtPath(lastInserted, endPath);
    const offset = (node: Node, index: number) =>
      Math.min(
        index,
        node instanceof Text ? node.length : node.childNodes.length,
      );
    const startOffset = offset(start, from.offset);
    const endOffset = offset(end, to.offset);
    if (backward)
      selection.setBaseAndExtent(end, endOffset, start, startOffset);
    else selection.setBaseAndExtent(start, startOffset, end, endOffset);
  }
  clearEditBoundaries(editor);
  return true;
};

const cloneListSelection = (
  editor: HTMLDivElement,
  caret: Range,
  selected: NonNullable<ReturnType<typeof selectedListItems>>,
) => {
  const { first, last, list, selectedLists, firstIndex, lastIndex } = selected;
  const outer = editorBlock(editor, list);
  const lists = adjacentBlocks(
    outer,
    outer.matches("ul,ol") ? "ul,ol" : outer.localName,
  );
  const copies = lists.map((element) => element.cloneNode(true));
  const fragment = editor.ownerDocument.createElement("div");
  fragment.append(...copies);
  const copiedLists = selectedLists
    .map((list) => {
      const root = editorBlock(editor, list);
      return nodeAtPath(copies[lists.indexOf(root)], nodePath(root, list));
    })
    .filter((list): list is Element => list instanceof Element);
  if (copiedLists.length !== selectedLists.length) return undefined;
  const items = listSelectionItems(copiedLists, firstIndex, lastIndex);
  const firstItem = items[0];
  const lastItem = items[items.length - 1];
  if (!firstItem || !lastItem) return undefined;
  const from = first.contains(caret.startContainer)
    ? {
        node: nodeAtPath(firstItem, nodePath(first, caret.startContainer)),
        offset: caret.startOffset,
      }
    : { node: firstItem, offset: 0 };
  const to = last.contains(caret.endContainer)
    ? {
        node: nodeAtPath(lastItem, nodePath(last, caret.endContainer)),
        offset: caret.endOffset,
      }
    : { node: lastItem, offset: lastItem.childNodes.length };

  return { lists, fragment, copiedLists, items, from, to };
};

const changeListDepth = (
  editor: HTMLDivElement,
  selection: Selection,
  format: ListDepthFormat,
) => {
  const caret = selection.getRangeAt(0);
  const selected = selectedListItems(editor, caret);
  if (!selected) return false;
  const { list, endList, lastIndex } = selected;
  if (format === "outdentList" && list !== endList) return false;
  const edit = cloneListSelection(editor, caret, selected);
  if (!edit) return false;
  const { lists, fragment, copiedLists, items, from, to } = edit;
  const [copiedList] = copiedLists;

  if (format === "indentList") {
    const previous = previousListItem(items[0]);
    if (!previous) return false;
    const child = previous.lastElementChild;
    const nested =
      child?.tagName === copiedList.tagName
        ? child
        : copiedList.ownerDocument.createElement(copiedList.localName);
    nested.append(...items);
    previous.append(nested);
    for (const list of copiedLists) if (!list.firstElementChild) list.remove();
  } else {
    const parent = parentListItem(copiedList);
    if (!parent) return false;
    const lifted = items[items.length - 1];
    const remaining = Array.from(copiedList.children).slice(lastIndex + 1);
    // Content after the lifted items must still follow them in reading order.
    if (remaining.length) {
      const suffix = copiedList.cloneNode(false);
      if (
        suffix instanceof HTMLOListElement &&
        copiedList instanceof HTMLOListElement
      )
        suffix.start = copiedList.start + lastIndex + 1;
      for (const item of remaining) suffix.appendChild(item);
      lifted.appendChild(suffix);
    }
    while (copiedList.nextSibling) lifted.appendChild(copiedList.nextSibling);
    parent.after(...items);
    if (!copiedList.firstElementChild) copiedList.remove();
  }

  return replaceEditedList(editor, selection, lists, fragment, caret, from, to);
};

const convertTaskList = (
  editor: HTMLDivElement,
  selection: Selection,
  caret: Range,
  selected: NonNullable<ReturnType<typeof selectedListItems>>,
  tag: "ul" | "ol",
) => {
  const edit = cloneListSelection(editor, caret, selected);
  if (!edit) return false;
  const { lists, fragment, copiedLists, items, from, to } = edit;
  for (const item of items) {
    const task = item.querySelector(taskItemCheckbox);
    const parent = task?.parentNode;
    if (!task || !parent) continue;
    const index = Array.from(parent.childNodes).indexOf(task);
    for (const point of [from, to]) {
      if (point.node === task) {
        point.node = parent;
        point.offset = index;
      } else if (point.node === parent && point.offset > index) point.offset--;
    }
    task.remove();
    if (!parent.hasChildNodes())
      parent.appendChild(editor.ownerDocument.createElement("br"));
  }

  const [first] = copiedLists;
  if (first.localName !== tag) {
    const last = copiedLists[copiedLists.length - 1];
    const suffix = last.cloneNode(false);
    if (last instanceof HTMLOListElement && suffix instanceof HTMLOListElement)
      suffix.start = last.start + selected.lastIndex + 1;
    for (const item of Array.from(last.children).slice(selected.lastIndex + 1))
      suffix.appendChild(item);

    const converted = editor.ownerDocument.createElement(tag);
    first.after(converted);
    converted.append(...items);
    if (suffix.hasChildNodes()) converted.after(suffix);
    for (const list of copiedLists) if (!list.firstElementChild) list.remove();
  }
  return replaceEditedList(editor, selection, lists, fragment, caret, from, to);
};

const selectionTouchesList = (editor: HTMLDivElement, range: Range) => {
  const common = range.commonAncestorContainer;
  const list = closest(common, "ul,ol");
  if (list && editor.contains(list)) return true;
  return (
    !range.collapsed &&
    common instanceof Element &&
    Array.from(common.querySelectorAll("ul,ol")).some((list) =>
      range.intersectsNode(list),
    )
  );
};

const listItemForTextBlock = (editor: HTMLDivElement, range: Range) => {
  const item = closest(range.startContainer, "li");
  return item &&
    editor.contains(item) &&
    item === closest(range.endContainer, "li") &&
    !closest(range.startContainer, "pre") &&
    !closest(range.endContainer, "pre")
    ? item
    : undefined;
};

type ListItemTextBlock = "p" | "h1" | "h2" | "h3" | "blockquote";

const listItemLine = (item: Element, tag: ListItemTextBlock) => {
  item.querySelector(taskItemCheckbox)?.remove();
  const line = item.ownerDocument.createElement(tag);
  while (
    item.firstChild &&
    !(
      item.firstChild instanceof Element &&
      item.firstChild.matches(blockElements)
    )
  )
    line.append(item.firstChild);
  const first = item.firstChild;
  if (!line.hasChildNodes() && first instanceof HTMLElement) {
    if (tag === "p" && first.matches("p,div")) return first;
    if (first.matches(`p,div,${headings}`)) {
      line.append(...first.childNodes);
      first.remove();
    }
  }
  if (!line.hasChildNodes())
    line.append(item.ownerDocument.createElement("br"));
  item.prepend(line);
  return line;
};

const listItemToTextBlock = (
  editor: HTMLDivElement,
  selection: Selection,
  caret: Range,
  item: Element,
  tag: ListItemTextBlock,
) => {
  const copy = item.cloneNode(true);
  if (!(copy instanceof Element)) return false;
  const from = nodeAtPath(copy, nodePath(item, caret.startContainer));
  const to = nodeAtPath(copy, nodePath(item, caret.endContainer));
  const heading = listItemLine(copy, tag);
  const startPath = heading.contains(from)
    ? nodePath(heading, from)
    : undefined;
  const endPath = heading.contains(to) ? nodePath(heading, to) : undefined;
  const startOffset = caret.startOffset;
  const endOffset = caret.endOffset;
  heading.setAttribute(unlistedLine, "");
  const fragment = editor.ownerDocument.createElement("div");
  fragment.append(...copy.childNodes);

  const replacement = editor.ownerDocument.createRange();
  replacement.selectNode(item);
  let liftListAncestors = 0;
  for (
    let parent = item.parentElement?.closest("li");
    parent && editor.contains(parent);
    parent = parent.parentElement?.closest("li")
  )
    liftListAncestors++;
  selectRange(selection, replacement);
  if (
    !pasteBlocks(editor, selection, fragment.innerHTML, { liftListAncestors })
  ) {
    selectRange(selection, caret);
    return false;
  }

  const inserted = editor.querySelector(`[${unlistedLine}]`);
  if (inserted) {
    inserted.removeAttribute(unlistedLine);
    if (startPath && endPath) {
      const start = nodeAtPath(inserted, startPath);
      const end = nodeAtPath(inserted, endPath);
      const offset = (node: Node, requested: number) =>
        Math.min(
          requested,
          node instanceof Text ? node.length : node.childNodes.length,
        );
      selection.setBaseAndExtent(
        start,
        offset(start, startOffset),
        end,
        offset(end, endOffset),
      );
    } else {
      selection.collapse(inserted, 0);
    }
  }
  return true;
};

const unlistItem = (item: Element, list: Element) => {
  const document = item.ownerDocument;
  const before = list.cloneNode(false);
  const after = list.cloneNode(false);
  const siblings = Array.from(list.children);
  const index = siblings.indexOf(item);
  for (const sibling of siblings.slice(0, index)) before.appendChild(sibling);
  for (const sibling of siblings.slice(index + 1)) after.appendChild(sibling);
  if (after instanceof HTMLOListElement && list instanceof HTMLOListElement)
    after.start = list.start + index + 1;

  const firstLine = listItemLine(item, "p");
  firstLine.setAttribute(unlistedLine, "");
  const fragment = document.createDocumentFragment();
  if (before.hasChildNodes()) fragment.append(before);
  fragment.append(...item.childNodes);
  if (after.hasChildNodes()) fragment.append(after);
  list.replaceWith(fragment);
};

const removeListMarker = (
  editor: HTMLDivElement,
  selection: Selection | null,
) => {
  if (!selection?.rangeCount || !selection.isCollapsed) return false;
  const caret = selection.getRangeAt(0);
  const item = closest(caret.startContainer, "li");
  const list = item?.parentElement;
  if (
    !(item instanceof HTMLLIElement) ||
    !list?.matches("ul,ol") ||
    !editor.contains(list)
  )
    return false;

  const leading = caret.cloneRange();
  leading.setStart(item, 0);
  if (
    leading.toString() ||
    leading.cloneContents().querySelector("br,ul,ol,hr,pre")
  )
    return false;

  // Include adjacent lists so the browser cannot insert the replacement into
  // one of them. For nested items, replace the outer list to keep its structure.
  const outerList = outermostList(editor, list);
  const lists = adjacentBlocks(outerList, "ul,ol");

  const document = editor.ownerDocument;
  const fragment = document.createElement("div");
  const copies = lists.map((element) => element.cloneNode(true));
  fragment.append(...copies);
  const copy = copies[lists.indexOf(outerList)];
  if (!(copy instanceof Element)) return false;
  const itemIndex = Array.from(outerList.querySelectorAll("li")).indexOf(item);
  const copiedItem = copy.querySelectorAll("li")[itemIndex];
  const copiedList = copiedItem?.parentElement;
  if (!copiedItem || !copiedList) return false;
  unlistItem(copiedItem, copiedList);

  // Replace the lists as whole objects in one native undo step. Temporary
  // boundaries stop insertHTML from joining the new line to adjacent blocks.
  const replacement = document.createRange();
  replacement.setStartBefore(lists[0]);
  replacement.setEndAfter(lists[lists.length - 1]);
  const inserted = replaceBlocks(
    selection,
    replacement,
    lists,
    `<hr ${editBoundary}>${fragment.innerHTML}<hr ${editBoundary}>`,
    caret,
  );
  if (!inserted) return false;
  clearEditBoundaries(editor);
  const paragraph = editor.querySelector(`[${unlistedLine}]`);
  if (paragraph) {
    paragraph.removeAttribute(unlistedLine);
    selection.collapse(paragraph, 0);
  }
  return true;
};

const selectedInlineCode = (range: Range) => {
  const container = range.startContainer;
  const code = closest(container, "code");
  if (
    code &&
    !code.closest("pre") &&
    code === closest(range.endContainer, "code")
  )
    return code;
  if (
    container === range.endContainer &&
    range.endOffset === range.startOffset + 1
  ) {
    const child = container.childNodes[range.startOffset];
    if (
      child instanceof Element &&
      child.matches("code") &&
      !child.closest("pre")
    )
      return child;
  }
  return undefined;
};

const wrapCodeInLink = (
  selection: Selection,
  range: Range,
  link: HTMLAnchorElement,
  code: HTMLElement,
) => {
  const clone = link.cloneNode(false);
  if (!(clone instanceof HTMLAnchorElement)) return false;
  if (link.contains(range.commonAncestorContainer)) {
    const before = range.cloneRange();
    before.setStart(link, 0);
    before.setEnd(range.startContainer, range.startOffset);
    const after = range.cloneRange();
    after.setStart(range.endContainer, range.endOffset);
    after.setEnd(link, link.childNodes.length);
    clone.append(before.cloneContents(), code, after.cloneContents());
  } else {
    clone.append(code);
  }

  const replacement = link.ownerDocument.createRange();
  replacement.selectNode(link);
  return replaceRange(selection, replacement, clone.outerHTML, range);
};

const toggleCode = (
  editor: HTMLDivElement,
  selection: Selection,
  range: Range,
) => {
  const document = editor.ownerDocument;
  const blocks = `p,div,li,${headings}`;
  const block = closest(range.startContainer, blocks);
  if (
    !block ||
    !editor.contains(block) ||
    block !== closest(range.endContainer, blocks)
  )
    return;

  const code = selectedInlineCode(range);
  if (code) {
    // Replacing only the CODE node lets the browser keep its formatting.
    // Replace the surrounding inline run in one undoable edit instead.
    const contents = inlineRunContents(block, code);
    const prefix = contents.cloneRange();
    prefix.setEndBefore(code);
    const index = prefix.cloneContents().querySelectorAll("code").length;
    const fragment = document.createElement("div");
    fragment.append(contents.cloneContents());
    const target = fragment.querySelectorAll("code")[index];
    if (!target) return;
    const span = document.createElement("span");
    const marker = "data-markdown-code-replacement";
    span.setAttribute(marker, "");
    span.textContent = target.textContent;
    target.replaceWith(span);
    let caretOffset = 0;
    if (range.collapsed) {
      const beforeCaret = range.cloneRange();
      beforeCaret.setStart(code, 0);
      caretOffset = beforeCaret.toString().length;
    }
    const collapsed = range.collapsed;
    if (!replaceRange(selection, contents, fragment.innerHTML, range)) return;
    const inserted = block.querySelector(`[${marker}]`);
    if (inserted) {
      inserted.removeAttribute(marker);
      if (collapsed && inserted.firstChild)
        selection.collapse(inserted.firstChild, caretOffset);
      else selection.selectAllChildren(inserted);
    }
    return;
  }
  if (range.collapsed || closest(range.startContainer, "pre")) return;
  const text = range.toString();
  const contents = range.cloneContents();
  if (contents.querySelector("br,code") || text.includes("\n")) return;
  const element = document.createElement("code");
  element.textContent = text;
  const startLink = closest(range.startContainer, "a");
  const endLink = closest(range.endContainer, "a");
  const wholeLink =
    range.startContainer === range.endContainer &&
    range.endOffset === range.startOffset + 1
      ? range.startContainer.childNodes[range.startOffset]
      : undefined;
  const link = startLink === endLink ? (startLink ?? wholeLink) : undefined;
  // Wrapping mixed linked and unlinked text in a code span would discard URLs.
  const insertedCode =
    link instanceof HTMLAnchorElement
      ? wrapCodeInLink(selection, range, link, element)
      : !startLink &&
        !endLink &&
        !contents.querySelector("a") &&
        document.execCommand("insertHTML", false, element.outerHTML);
  if (insertedCode && selection.anchorNode) {
    const inserted = closest(selection.anchorNode, "code");
    if (inserted) selection.selectAllChildren(inserted);
  }
};

const handleEditingShortcut = (
  event: InputEvent,
  editor: HTMLDivElement,
  selection: Selection | null,
  features: MarkdownInputFeatures | undefined,
) => {
  switch (event.inputType) {
    case "insertText": {
      const text = event.data?.replaceAll("\u00a0", " ");
      if (
        features?.shortcuts === false ||
        !text ||
        (!text.endsWith(" ") && !/^-{1,3}$/.test(text))
      )
        return false;
      return (
        (text === " " &&
          formatEnabled(features, "taskList") &&
          matchTask(editor, selection)) ||
        insertBlockShortcut(editor, selection, features, text)
      );
    }
    case "deleteContentBackward":
      return (
        removeListMarker(editor, selection) ||
        mergeWithHeading(editor, selection)
      );
    default:
      return false;
  }
};

const nativeInlineFormats = new Map<string, MarkdownFormat>([
  ["formatBold", "bold"],
  ["formatItalic", "italic"],
  ["formatStrikeThrough", "strike"],
]);

export const runMarkdownSurface = Effect.fnUntraced(function* (
  node: HTMLDivElement,
  initial: MarkdownSurfaceArgs,
  changes: Stream.Stream<MarkdownSurfaceArgs>,
  send: (message: typeof Message.Type) => void,
) {
  const document = node.ownerDocument;
  const selection = document.getSelection();
  let shiftHeld = false;
  let current = initial;
  const source = initial.value;
  let baseline = "";
  let last = "";
  let supported = false;
  let composing = false;
  let applyingSurfaceEdit = false;
  let inputRevision = 0;
  let replacementPending = false;
  let remounting = false;
  let savedRange: Range | undefined;
  let slashText: Text | undefined;
  let openingSlash = false;
  let toolbarMenu: { trigger: MarkdownToolbar; query: string } | undefined;
  let tools: typeof MarkdownTools.Type = null;
  let slashHint: (typeof Message.Type & { _tag: "SlashHintChanged" })["hint"] =
    null;
  let activeMarks: readonly MarkdownFormat[] = [];
  let activeHeading: (typeof headingFormats)[number] | null = null;
  let textBlockBlocked = false;
  let listDepth = { indentList: false, outdentList: false };
  const codeBlockIds = new WeakMap<HTMLPreElement, number>();
  let nextCodeBlockId = 0;
  let codeBlocks: Extract<
    typeof Message.Type,
    { _tag: "CodeBlocksChanged" }
  >["blocks"] = [];
  let ownsHistory = false;
  let atHistoryBase = true;
  let historyBase = "";
  let history = { undo: false, redo: false };
  const pending: string[] = [];
  type LinkPosition = Extract<
    typeof Message.Type,
    { _tag: "LinkPositionChanged" }
  >["position"];
  let linkTarget:
    | {
        range: Range;
        anchor: HTMLAnchorElement | undefined;
        position: LinkPosition;
      }
    | undefined;
  let nextLinkId = 0;
  let dismissedLink: HTMLAnchorElement | undefined;
  let applyingLink = false;

  const editable = () => supported && !current.disabled;
  const canOpenSlash = () =>
    current.features?.slashMenu !== false && current.slashItems.length > 0;
  const hasVariables = () =>
    current.slashItems.some((item) => item._tag === "Variable");
  const canOpenToolbarMenu = (trigger: MarkdownToolbar) =>
    toolbarVariableMenuEnabled(current.features, trigger, hasVariables());
  const updateHistory = () => {
    const next = {
      undo:
        editable() &&
        ownsHistory &&
        !atHistoryBase &&
        document.queryCommandEnabled("undo"),
      redo: editable() && ownsHistory && document.queryCommandEnabled("redo"),
    };
    if (history.undo === next.undo && history.redo === next.redo) return;
    history = next;
    send(Message.HistoryChanged({ history }));
  };
  const inside = (range: Range) => node.contains(range.commonAncestorContainer);
  const wrapper = node.closest("[data-slot=markdown-input]");
  const view = document.defaultView;
  const visualViewport = view?.visualViewport;
  const touchViewport = view?.matchMedia("(any-pointer: coarse)");
  const touchSelection = view?.matchMedia("(pointer: coarse)");
  const visibleViewport = () => {
    const layout = document.documentElement;
    const left = visualViewport?.offsetLeft ?? 0;
    const top = visualViewport?.offsetTop ?? 0;
    const width = visualViewport?.width ?? layout.clientWidth;
    const height = visualViewport?.height ?? layout.clientHeight;
    // Pinch zoom also shrinks the visual viewport. Compare at layout scale
    // before treating the missing height as an on-screen keyboard.
    const keyboard =
      touchViewport?.matches === true &&
      layout.clientHeight - height * (visualViewport?.scale ?? 1) > 100;
    return { left, top, right: left + width, bottom: top + height, keyboard };
  };
  const linkAt = (range: Range) => {
    const anchor = closest(range.startContainer, "a");
    return anchor instanceof HTMLAnchorElement &&
      node.contains(anchor) &&
      anchor === closest(range.endContainer, "a")
      ? anchor
      : undefined;
  };
  const linkPosition = (
    range: Range,
    anchor?: HTMLAnchorElement,
  ): LinkPosition => {
    const target = anchor ?? range;
    const bounds =
      Array.from(target.getClientRects()).at(-1) ??
      target.getBoundingClientRect();
    const editorBounds = node.getBoundingClientRect();
    const left = bounds.height ? bounds.left : editorBounds.left + 16;
    const top = bounds.height ? bounds.top : editorBounds.top + 12;
    const bottom = bounds.height ? bounds.bottom : top + 24;
    const viewport = visibleViewport();
    const formHeight =
      wrapper
        ?.querySelector("[data-markdown-link-form]")
        ?.getBoundingClientRect().height || 100;
    const above =
      viewport.bottom - bottom < formHeight && top - viewport.top > formHeight;
    return {
      x: Math.max(viewport.left + 4, Math.min(left, viewport.right - 324)),
      y: above
        ? Math.min(top - 5, viewport.bottom - 5)
        : Math.max(
            viewport.top + 5,
            Math.min(bottom + 5, viewport.bottom - formHeight - 5),
          ),
      above,
    };
  };
  const hideLink = (dismiss = false) => {
    if (!linkTarget) return;
    if (dismiss) dismissedLink = linkTarget.anchor;
    linkTarget = undefined;
    send(Message.LinkHidden());
  };
  const openLink = (
    range: Range,
    anchor: HTMLAnchorElement | undefined,
    focus: boolean,
  ) => {
    const position = linkPosition(range, anchor);
    linkTarget = { range: range.cloneRange(), anchor, position };
    send(
      Message.LinkOpened({
        id: nextLinkId++,
        href: anchor?.getAttribute("href") ?? null,
        focus,
        position,
      }),
    );
  };
  const syncLink = (focused: Element | null, range?: Range) => {
    if (applyingLink) return;
    if (!editable() || !formatEnabled(current.features, "link")) {
      hideLink();
      return;
    }
    if (!(
      focused?.closest("[data-markdown-link-form]") &&
      wrapper?.contains(focused)
    )) {
      const anchor = range?.collapsed ? linkAt(range) : undefined;
      if (dismissedLink !== anchor) dismissedLink = undefined;
      const previous = linkTarget?.range;
      const sameRange =
        range &&
        previous &&
        range.startContainer === previous.startContainer &&
        range.startOffset === previous.startOffset &&
        range.endContainer === previous.endContainer &&
        range.endOffset === previous.endOffset;
      if (range && anchor && anchor !== dismissedLink) {
        if (linkTarget?.anchor !== anchor) openLink(range, anchor, false);
      } else if (!sameRange) {
        hideLink();
      }
    }
    if (!linkTarget) return;
    const position = linkPosition(linkTarget.range, linkTarget.anchor);
    if (
      position.x === linkTarget.position.x &&
      position.y === linkTarget.position.y &&
      position.above === linkTarget.position.above
    )
      return;
    linkTarget.position = position;
    send(Message.LinkPositionChanged({ position }));
  };
  const registry = "Highlight" in globalThis ? CSS.highlights : undefined;
  const paintedRanges: Array<{ highlight: Highlight; range: Range }> = [];
  const clearHighlights = () => {
    for (const { highlight, range } of paintedRanges) highlight.delete(range);
    paintedRanges.length = 0;
  };
  const paintCode = () => {
    if (!registry) return;
    clearHighlights();
    for (const block of node.querySelectorAll("pre[data-language]")) {
      if (!(block instanceof HTMLPreElement)) continue;
      for (const { token, range } of codeHighlightRanges(block)) {
        const name = highlightName(token);
        let highlight = registry.get(name);
        if (!highlight) {
          highlight = new Highlight();
          registry.set(name, highlight);
        }
        highlight.add(range);
        paintedRanges.push({ highlight, range });
      }
    }
  };
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const style = document.createElement("style");
      style.textContent = editorHighlightCss;
      document.head.append(style);
      return style;
    }),
    (style) =>
      Effect.sync(() => {
        clearHighlights();
        style.remove();
      }),
  );
  // Place the native selects over the blocks without putting controls in
  // contenteditable, where typing, paste and undo could move or copy them.
  const syncCodeBlocks = () => {
    const blocks =
      editable() && current.features?.codeLanguage !== false && wrapper
        ? Array.from(node.querySelectorAll("pre"), (block) => {
            let id = codeBlockIds.get(block);
            if (id === undefined) {
              id = nextCodeBlockId++;
              codeBlockIds.set(block, id);
            }
            const frame = wrapper.getBoundingClientRect();
            const bounds = block.getBoundingClientRect();
            return {
              id,
              language: block.dataset.language ?? "",
              left: bounds.left - frame.left - wrapper.clientLeft + 1,
              right:
                frame.left +
                wrapper.clientLeft +
                wrapper.clientWidth -
                bounds.right +
                1,
              top: bounds.top - frame.top - wrapper.clientTop + 1,
            };
          })
        : [];
    if (
      blocks.length === codeBlocks.length &&
      blocks.every((block, index) => {
        const previous = codeBlocks[index];
        return (
          previous.id === block.id &&
          previous.language === block.language &&
          previous.top === block.top &&
          previous.left === block.left &&
          previous.right === block.right
        );
      })
    )
      return;
    codeBlocks = blocks;
    send(Message.CodeBlocksChanged({ blocks }));
  };
  const setSlashHint = (hint: typeof slashHint) => {
    if (hint?.x === slashHint?.x && hint?.y === slashHint?.y) return;
    slashHint = hint;
    send(Message.SlashHintChanged({ hint }));
  };
  const setTools = (next: typeof MarkdownTools.Type) => {
    const previous = tools;
    if (next === previous) return;
    if (
      next &&
      previous &&
      next.kind === previous.kind &&
      next.x === previous.x &&
      next.y === previous.y &&
      next.trigger === previous.trigger &&
      next.toolbarQuery === previous.toolbarQuery &&
      next.selectionPosition?.x === previous.selectionPosition?.x &&
      next.selectionPosition?.y === previous.selectionPosition?.y &&
      next.maxHeight === previous.maxHeight &&
      next.above === previous.above &&
      next.items.length === previous.items.length &&
      next.items.every((item, index) => {
        const previousItem = previous.items[index];
        return (
          markdownMenuKey(item) === markdownMenuKey(previousItem) &&
          item.label === previousItem.label
        );
      })
    )
      return;
    tools = next;
    send(Message.ToolsChanged({ tools }));
  };
  const closeTools = () => {
    slashText = undefined;
    toolbarMenu = undefined;
    setTools(null);
  };
  const updateMarks = (range?: Range) => {
    const marks: MarkdownFormat[] = [];
    let heading: typeof activeHeading = null;
    if (range && !closest(range.commonAncestorContainer, "pre")) {
      const block = closest(range.commonAncestorContainer, "h1,h2,h3");
      if (block)
        heading = headingFormats[headingTags.indexOf(block.localName)] ?? null;
      if (document.queryCommandState("bold")) marks.push("bold");
      if (document.queryCommandState("italic")) marks.push("italic");
      if (document.queryCommandState("strikeThrough")) marks.push("strike");
      if (selectedInlineCode(range)) marks.push("code");
    }
    const selected = range && selectedListItems(node, range);
    const blockTextFormat = !!(
      range &&
      selectionTouchesList(node, range) &&
      !listItemForTextBlock(node, range)
    );
    const indentList = !!(selected && previousListItem(selected.first));
    const outdentList = !!(
      selected &&
      selected.list === selected.endList &&
      parentListItem(selected.list)
    );
    if (
      marks.join(",") === activeMarks.join(",") &&
      heading === activeHeading &&
      blockTextFormat === textBlockBlocked &&
      indentList === listDepth.indentList &&
      outdentList === listDepth.outdentList
    )
      return;
    activeMarks = marks;
    activeHeading = heading;
    textBlockBlocked = blockTextFormat;
    listDepth = { indentList, outdentList };
    send(Message.MarksChanged({ marks, heading, listDepth, textBlockBlocked }));
  };
  const slashRange = (range: Range) => {
    if (
      !slashText ||
      !range.collapsed ||
      range.startContainer !== slashText ||
      range.startOffset !== slashText.length ||
      !/^\/[^/\n]{0,40}$/.test(slashText.data)
    )
      return undefined;
    const marker = range.cloneRange();
    marker.setStart(slashText, 0);
    return marker;
  };
  const syncTools = () => {
    const focused = document.activeElement;
    if (
      !editable() ||
      composing ||
      !wrapper ||
      focused !== node ||
      !selection?.rangeCount
    ) {
      syncLink(focused);
      setSlashHint(null);
      if (
        !focused?.closest("[data-markdown-selection-tools]") ||
        !wrapper?.contains(focused)
      ) {
        closeTools();
      }
      if (!editable() || !wrapper?.contains(focused)) {
        updateMarks();
      }
      return;
    }
    const range = selection.getRangeAt(0);
    const inEditor = inside(range);
    if (!inEditor || closest(range.commonAncestorContainer, "pre")) {
      syncLink(focused);
      setSlashHint(null);
      closeTools();
      updateMarks(inEditor ? range : undefined);
      return;
    }
    syncLink(focused, range);
    if (toolbarMenu && !canOpenToolbarMenu(toolbarMenu.trigger))
      toolbarMenu = undefined;
    const toolbarQuery = toolbarMenu?.query;
    const emptyLine =
      !toolbarMenu && canOpenSlash() ? emptySlashLine(node, range) : undefined;
    if (emptyLine && emptyLine !== node) {
      const caret = range.getBoundingClientRect();
      const line = caret.height ? caret : emptyLine.getBoundingClientRect();
      const origin = wrapper.getBoundingClientRect();
      setSlashHint({
        x: line.left - origin.left - wrapper.clientLeft,
        y: line.top - origin.top - wrapper.clientTop + line.height / 2,
      });
    } else {
      setSlashHint(null);
    }
    updateMarks(range);
    const marker = canOpenSlash() ? slashRange(range) : undefined;
    if (slashText && !marker) slashText = undefined;
    const menu = marker !== undefined || toolbarQuery !== undefined;
    if (
      !menu &&
      (range.collapsed ||
        !selectionToolbarEnabled(current.features, hasVariables()))
    ) {
      setTools(null);
      return;
    }
    const anchor = (marker ?? range).getBoundingClientRect();
    const surface = node.getBoundingClientRect();
    const left = anchor.height ? anchor.left : surface.left + 16;
    const topEdge = anchor.height ? anchor.top : surface.top + 12;
    const bottom = anchor.height ? anchor.bottom : topEdge + 24;
    const origin = wrapper.getBoundingClientRect();
    const viewport = visibleViewport();
    const selectionBounds = wrapper
      .querySelector("[data-markdown-selection-tools]")
      ?.getBoundingClientRect();
    const selectionHeight = selectionBounds?.height || 38;
    const touch = touchSelection?.matches === true;
    const selectionGap = touch ? 20 : 5;
    const spaceAboveSelection = topEdge - viewport.top;
    const spaceBelowSelection = viewport.bottom - bottom;
    const selectionSpace = selectionHeight + selectionGap;
    const above = touch
      ? spaceBelowSelection < selectionSpace &&
        spaceAboveSelection > spaceBelowSelection
      : spaceAboveSelection >= selectionSpace &&
        (topEdge - surface.top >= selectionSpace ||
          spaceBelowSelection < selectionSpace);
    // Touch selection handles need room below the text. If the native menu
    // may open on the same side as ours, leave room for it as well.
    const nativeMenuSpace = 56;
    const gap =
      touch && (above || spaceAboveSelection < nativeMenuSpace)
        ? Math.max(
            selectionGap,
            Math.min(
              selectionGap + nativeMenuSpace,
              (above ? spaceAboveSelection : spaceBelowSelection) -
                selectionHeight,
            ),
          )
        : selectionGap;
    const selectionWidth =
      selectionBounds?.width || (hasVariables() ? 208 : 170);
    const originLeft = origin.left + wrapper.clientLeft;
    const originTop = origin.top + wrapper.clientTop;
    // Anchor the toolbar to the editor so it moves with the selection on
    // scroll without waiting for a viewport event and a component render.
    const selectionPosition = {
      x: Math.max(
        4,
        Math.min(left - originLeft, wrapper.clientWidth - selectionWidth - 4),
      ),
      y: (above ? topEdge - selectionHeight - gap : bottom + gap) - originTop,
    };
    if (!menu) {
      setTools({ kind: "selection", ...selectionPosition, items: [] });
      return;
    }
    const query = (toolbarQuery ?? slashText?.data.slice(1) ?? "")
      .replaceAll("\u00a0", " ")
      .trim()
      .toLocaleLowerCase();
    const items = current.slashItems.filter(
      (item) =>
        (!toolbarMenu || item._tag === "Variable") &&
        (item.label.toLocaleLowerCase().includes(query) ||
          (item._tag === "Variable" &&
            item.key.toLocaleLowerCase().includes(query))),
    );
    const menuHeight = Math.min(
      256,
      Math.max(38, items.length * 28 + 10) + (toolbarQuery ? 28 : 0),
    );
    const trigger =
      toolbarMenu &&
      wrapper.querySelector(
        `[data-markdown-menu-trigger="${toolbarMenu.trigger}"]`,
      );
    const triggerBounds = trigger?.getBoundingClientRect();
    const selectionAnchor =
      toolbarMenu?.trigger === "selection" ? selectionBounds : undefined;
    // The menu uses viewport coordinates; the selection toolbar uses editor coordinates.
    const offsetX = selectionAnchor
      ? originLeft + selectionPosition.x - selectionAnchor.left
      : 0;
    const offsetY = selectionAnchor
      ? originTop + selectionPosition.y - selectionAnchor.top
      : 0;
    const anchorTop = triggerBounds ? triggerBounds.top + offsetY : topEdge;
    const anchorBottom = triggerBounds
      ? triggerBounds.bottom + offsetY
      : bottom;
    const roomBelow = viewport.bottom - anchorBottom - 10;
    const roomAbove = anchorTop - viewport.top - 10;
    const menuAbove =
      roomBelow < (triggerBounds && !viewport.keyboard ? 72 : menuHeight) &&
      roomAbove > roomBelow;
    const maxHeight = Math.min(
      256,
      viewport.bottom - viewport.top - 10,
      Math.max(48, menuAbove ? roomAbove : roomBelow),
    );
    const height = Math.min(menuHeight, maxHeight);
    setTools({
      kind: "slash",
      x: Math.max(
        viewport.left + 4,
        triggerBounds
          ? Math.min(triggerBounds.left + offsetX, viewport.right - 244)
          : Math.min(left, Math.min(origin.right, viewport.right) - 256),
      ),
      y: menuAbove
        ? Math.min(anchorTop - 5, viewport.bottom - 5)
        : Math.max(
            viewport.top + 5,
            Math.min(anchorBottom + 5, viewport.bottom - height - 5),
          ),
      items,
      trigger: toolbarMenu?.trigger,
      toolbarQuery,
      selectionPosition:
        toolbarMenu?.trigger === "selection" ? selectionPosition : undefined,
      maxHeight,
      above: menuAbove,
    });
  };
  const rememberSelection = () => {
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (inside(range)) savedRange = range.cloneRange();
  };
  const syncSelection = () => {
    if (
      editable() &&
      !composing &&
      document.activeElement === node &&
      selection
    ) {
      const task = taskAtCaret(node, selection);
      if (
        task &&
        selection.anchorNode &&
        taskTextStart(task).comparePoint(
          selection.anchorNode,
          selection.anchorOffset,
        ) < 0
      )
        placeTaskCaret(selection, task);
    }
    rememberSelection();
    syncTools();
  };
  const syncTasks = () => {
    for (const task of node.querySelectorAll<HTMLInputElement>(
      "input[data-markdown-task]",
    )) {
      task.disabled = !editable();
      task.contentEditable = "false";
      task.setAttribute("aria-label", current.taskLabel);
    }
  };
  const syncPlaceholders = () => {
    // Serialization drops spaces and empty blocks that still occupy the surface.
    node.toggleAttribute(
      "data-markdown-has-content",
      !!node.textContent || !!node.querySelector(formattedBlocks),
    );
    const attribute = "data-heading-placeholder";
    for (const heading of node.querySelectorAll(`${headings},[${attribute}]`)) {
      const label =
        editable() && !heading.textContent
          ? current.headingLabels[headingTags.indexOf(heading.localName)]
          : undefined;
      if (!label) heading.removeAttribute(attribute);
      else if (heading.getAttribute(attribute) !== label)
        heading.setAttribute(attribute, label);
    }
  };
  const publish = (edit?: MarkdownSurfaceEdit) => {
    if (applyingSurfaceEdit) return;
    syncCodeBlocks();
    syncPlaceholders();
    // WebKit strips contenteditable from inserted HTML, including restored edits.
    for (const divider of node.querySelectorAll(
      'hr:not([contenteditable="false"])',
    ))
      divider.setAttribute("contenteditable", "false");
    if (!editable() || composing || replacementPending) return;
    paintCode();
    const value = serializeBlocks(node);
    if (value === last) {
      if (edit) send(edit);
      return;
    }
    last = value;
    const markdown = value === baseline ? source : value;
    // Keep recent values so batched host echoes do not overwrite newer input.
    if (pending.length === 32) pending.shift();
    pending.push(markdown);
    send(
      edit
        ? { ...edit, value: markdown }
        : Message.Changed({ value: markdown }),
    );
  };
  const applySurfaceEdit = (apply: () => MarkdownSurfaceEdit | undefined) => {
    if (applyingSurfaceEdit) return false;
    // Commands can fire input synchronously. Publish the outcome once, with
    // its editor action instead of the browser command used to perform it.
    applyingSurfaceEdit = true;
    let edit: MarkdownSurfaceEdit | undefined;
    try {
      edit = apply();
    } finally {
      applyingSurfaceEdit = false;
    }
    if (!edit) return false;
    syncTasks();
    syncSelection();
    publish(edit);
    return true;
  };
  const applyHardBreak = (): MarkdownSurfaceEdit | undefined =>
    insertHardBreak(node, selection)
      ? { _tag: "HardBreakInserted" }
      : undefined;
  const applyListDepth = (format: ListDepthFormat) =>
    editable() &&
    !replacementPending &&
    formatEnabled(current.features, format) &&
    !!selection?.rangeCount &&
    applySurfaceEdit(() =>
      changeListDepth(node, selection, format)
        ? { _tag: "ListDepthChanged", format }
        : undefined,
    );
  const clipboardDocument = (
    markdown: string,
    text: string,
    clipboardHtml: string,
  ) => {
    let parsed = parseEditorMarkdown(markdown || text);
    if (
      !markdown &&
      parsed.document.blocks.every(
        (block) =>
          block._tag === "Paragraph" &&
          block.content.every((inline) => inline._tag === "Text"),
      )
    ) {
      const list = clipboardListMarkdown(document, clipboardHtml);
      if (!list) return undefined;
      parsed = parseEditorMarkdown(list);
    }
    return parsed.supported ? parsed.document : undefined;
  };
  const load = Effect.fnUntraced(function* () {
    const parsed = parseEditorMarkdown(source);
    const root = yield* renderEditorDocument(
      document,
      parsed.document,
      current.taskLabel,
    );
    node.replaceChildren(...(root?.childNodes ?? []));
    baseline = parsed.supported ? serializeBlocks(node) : "";
    last = baseline;
    supported = parsed.supported;
    syncTasks();
    syncPlaceholders();
    paintCode();
    send(Message.Loaded({ supported }));
    syncCodeBlocks();
  });
  const replace = () => {
    // WebKit can replay edits from the old document if the editable root is reused.
    remounting = true;
    send(
      Message.SurfaceReplaced({
        restoreFocus: document.activeElement === node,
      }),
    );
  };
  yield* load();
  if (initial.restoreFocus && document.activeElement === document.body) {
    node.focus({ preventScroll: true });
    if (document.activeElement === node) selection?.collapse(node, 0);
  }

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const observer = new ResizeObserver(syncCodeBlocks);
      observer.observe(node);
      if (wrapper) observer.observe(wrapper);
      return observer;
    }),
    (observer) => Effect.sync(() => observer.disconnect()),
  );

  const listeners = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );
  const options = { signal: listeners.signal };
  const capture = { ...options, capture: true };
  const runClipboardRender = Effect.runForkWith(yield* Effect.context<never>());
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Shift") shiftHeld = true;
      else if (!event.shiftKey) shiftHeld = false;
    },
    capture,
  );
  document.addEventListener(
    "keyup",
    (event) => {
      if (!event.shiftKey) shiftHeld = false;
    },
    capture,
  );
  view?.addEventListener(
    "blur",
    () => {
      shiftHeld = false;
    },
    options,
  );
  document.addEventListener("selectionchange", syncSelection, options);
  document.addEventListener("focusin", syncTools, options);
  document.addEventListener(
    "input",
    (event) => {
      toolbarMenu = undefined;
      if (
        !ownsHistory ||
        (event.target instanceof Element &&
          (node.contains(event.target) ||
            (wrapper?.contains(event.target) &&
              event.target.matches("[data-markdown-code-language]"))))
      )
        return;
      // Don't undo through another control's edits: the browser stack is document-wide.
      ownsHistory = false;
      queueMicrotask(updateHistory);
    },
    { ...options, capture: true },
  );
  document.addEventListener("scroll", syncTools, {
    ...options,
    capture: true,
    passive: true,
  });
  view?.addEventListener("resize", syncTools, options);
  visualViewport?.addEventListener("resize", syncTools, options);
  visualViewport?.addEventListener("scroll", syncTools, options);
  node.addEventListener("focusout", rememberSelection, options);
  node.addEventListener(
    "focusin",
    (event) => {
      if (
        event.target === node &&
        event.relatedTarget instanceof HTMLSelectElement &&
        event.relatedTarget.matches("[data-markdown-code-language]") &&
        wrapper?.contains(event.relatedTarget) &&
        selection &&
        savedRange &&
        inside(savedRange)
      )
        selectRange(selection, savedRange);
    },
    options,
  );
  node.addEventListener("blur", () => setSlashHint(null), options);
  node.addEventListener(
    "input",
    (event) => {
      inputRevision++;
      if (openingSlash) {
        openingSlash = false;
        if (selection?.anchorNode instanceof Text)
          slashText = selection.anchorNode;
      }
      if (event.target instanceof HTMLInputElement) {
        // Keep the markup and the live property in sync for native edits that copy a task.
        event.target.toggleAttribute("checked", event.target.checked);
      } else if (event instanceof InputEvent) {
        if (event.inputType === "historyUndo") {
          atHistoryBase = serializeBlocks(node) === historyBase;
        } else if (event.inputType === "historyRedo") {
          clearEditBoundaries(node);
          atHistoryBase = false;
        } else {
          if (!ownsHistory) historyBase = last;
          ownsHistory = true;
          atHistoryBase = false;
        }
        updateHistory();
      }
      syncSelection();
      publish(
        event instanceof InputEvent
          ? { _tag: "Input", inputType: event.inputType }
          : undefined,
      );
    },
    options,
  );
  node.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!editable() || !(target instanceof Element)) return;
      if (
        target.closest("a") ||
        (selection &&
          target instanceof HTMLInputElement &&
          target.matches("[data-markdown-task]") &&
          applySurfaceEdit(() => {
            const checked = !target.hasAttribute("checked");
            return toggleTaskCheckbox(node, target, selection)
              ? { _tag: "TaskToggled", checked }
              : undefined;
          }))
      )
        event.preventDefault();
    },
    options,
  );
  node.addEventListener(
    "keydown",
    (event) => {
      if (composing || event.isComposing) return;
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        editable() &&
        document.activeElement === node &&
        selection &&
        movePastTaskMarker(node, selection, event.key)
      ) {
        event.preventDefault();
        syncSelection();
        return;
      }
      const key = event.key.toLowerCase();
      if (
        key === "tab" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        tools?.kind !== "slash" &&
        current.features?.shortcuts !== false
      ) {
        const format = event.shiftKey ? "outdentList" : "indentList";
        const task = event.target;
        if (
          selection &&
          editable() &&
          !replacementPending &&
          formatEnabled(current.features, format) &&
          task instanceof HTMLInputElement &&
          task.matches("[data-markdown-task]")
        ) {
          const item = task.closest("li");
          if (
            item &&
            (event.shiftKey
              ? item.parentElement && parentListItem(item.parentElement)
              : previousListItem(item))
          ) {
            node.focus({ preventScroll: true });
            placeTaskCaret(selection, task);
          }
        }
        if (document.activeElement === node && applyListDepth(format)) {
          event.preventDefault();
          return;
        }
      }
      // WebKit can send insertParagraph for Shift+Enter. Require a Shift
      // press because iOS also sets shiftKey when Return auto-capitalizes.
      if (
        key === "enter" &&
        shiftHeld &&
        event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        tools?.kind !== "slash" &&
        editable() &&
        !replacementPending &&
        applySurfaceEdit(applyHardBreak)
      ) {
        event.preventDefault();
        return;
      }
      if (
        !event.altKey &&
        (event.metaKey || event.ctrlKey) &&
        (key === "z" || key === "y")
      ) {
        const action = key === "y" || event.shiftKey ? "redo" : "undo";
        if (!history[action] || !formatEnabled(current.features, action))
          event.preventDefault();
        return;
      }
      if (event.key === "Escape" && linkTarget) {
        event.preventDefault();
        hideLink(true);
      } else if (event.key === "Escape" && tools) {
        event.preventDefault();
        closeTools();
      } else if (tools?.kind === "slash") {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          send(
            Message.MenuMoved({
              direction: event.key === "ArrowDown" ? 1 : -1,
            }),
          );
        } else if (event.key === "Enter") {
          event.preventDefault();
          send(Message.MenuPicked({}));
        } else if (
          toolbarMenu &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey
        ) {
          if (event.key === "Backspace") {
            event.preventDefault();
            toolbarMenu.query = toolbarMenu.query.slice(0, -1);
            syncTools();
          } else if (event.key.length === 1) {
            event.preventDefault();
            toolbarMenu.query = (toolbarMenu.query + event.key).slice(0, 40);
            syncTools();
          }
        }
      }
    },
    options,
  );
  node.addEventListener(
    "compositionstart",
    () => {
      composing = true;
      send(Message.CompositionStarted());
      syncTools();
    },
    options,
  );
  const finishedComposition = Stream.fromEventListener(
    node,
    "compositionend",
  ).pipe(Stream.map(() => ({ _tag: "CompositionEnded" as const })));
  const writeClipboard = (event: ClipboardEvent) => {
    if (!supported || !event.clipboardData || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (range.collapsed || !inside(range)) return;
    const markdown = copyMarkdown(node, range);
    if (!markdown) return;
    if (event.type === "cut") {
      if (!editable() || composing || replacementPending) return;
      const entireDocument =
        atDocumentEdge(node, range.startContainer, range.startOffset, false) &&
        atDocumentEdge(node, range.endContainer, range.endOffset, true);
      if (
        !applySurfaceEdit(() => {
          if (entireDocument) selectRange(selection, contentsOf(node));
          const removed = entireDocument
            ? pasteBlocks(node, selection, "", { trailingParagraph: true })
            : document.execCommand("delete");
          if (!removed && entireDocument) selectRange(selection, range);
          return removed ? { _tag: "Cut" } : undefined;
        })
      )
        return;
    }
    event.clipboardData.setData("text/plain", markdown);
    event.clipboardData.setData("text/markdown", markdown);
    event.preventDefault();
  };
  node.addEventListener("copy", writeClipboard, options);
  node.addEventListener("cut", writeClipboard, options);
  node.addEventListener(
    "paste",
    (event) => {
      event.preventDefault();
      if (
        !editable() ||
        composing ||
        replacementPending ||
        !selection?.rangeCount
      )
        return;
      const range = selection.getRangeAt(0);
      const clipboard = event.clipboardData;
      if (!inside(range) || !clipboard) return;
      slashText = undefined;
      const markdown = clipboard.getData("text/markdown");
      const text = clipboard.getData("text/plain") || markdown;
      const codeAt = (position: Node) =>
        closest(position, "pre") ?? closest(position, "code");
      const startCode = codeAt(range.startContainer);
      const endCode = codeAt(range.endContainer);
      const crossesCodeBlock =
        startCode !== endCode &&
        (startCode?.tagName === "PRE" || endCode?.tagName === "PRE");
      const parsed =
        !startCode || startCode !== endCode
          ? clipboardDocument(markdown, text, clipboard.getData("text/html"))
          : undefined;
      const insert = (
        html?: string,
        block = false,
        trailingParagraph = false,
      ) =>
        applySurfaceEdit(() => {
          if (html) {
            const inserted = block
              ? pasteBlocks(node, selection, html, { trailingParagraph })
              : document.execCommand("insertHTML", false, html);
            if (inserted) {
              return { _tag: "Pasted" };
            }
          }
          return text && document.execCommand("insertText", false, text)
            ? { _tag: "Pasted" }
            : undefined;
        });
      const revision = ++inputRevision;
      if (!parsed) {
        if (crossesCodeBlock && text) {
          const plain = document.createElement("div");
          for (const line of text.split(/\r\n?|\n/)) {
            const paragraph = document.createElement("p");
            paragraph.textContent = line;
            plain.append(paragraph);
          }
          insert(plain.innerHTML, true);
        } else insert();
        return;
      }
      const target = range.cloneRange();
      runClipboardRender(
        renderEditorDocument(document, parsed, current.taskLabel).pipe(
          Effect.map((root) => {
            // Rendering can finish after the user moves or edits the document.
            if (
              revision !== inputRevision ||
              replacementPending ||
              composing ||
              !editable() ||
              document.activeElement !== node ||
              !selection.rangeCount
            )
              return;
            const caret = selection.getRangeAt(0);
            if (
              caret.compareBoundaryPoints(Range.START_TO_START, target) ||
              caret.compareBoundaryPoints(Range.END_TO_END, target)
            )
              return;
            const first = root?.firstElementChild;
            const inline =
              !crossesCodeBlock &&
              first?.tagName === "P" &&
              root?.childElementCount === 1;
            const trailingParagraph = root?.lastElementChild?.tagName === "HR";
            insert(
              inline ? first.innerHTML : root?.innerHTML,
              !inline,
              trailingParagraph,
            );
          }),
        ),
        options,
      );
    },
    options,
  );
  node.addEventListener("drop", (event) => event.preventDefault(), options);
  node.addEventListener(
    "beforeinput",
    (event) => {
      const editing = !event.isComposing && !composing && editable();
      if (
        editing &&
        event.inputType === "insertText" &&
        event.data === "/" &&
        canOpenSlash() &&
        selection?.rangeCount
      ) {
        openingSlash =
          emptySlashLine(node, selection.getRangeAt(0)) !== undefined;
      }
      if (
        editing &&
        event.cancelable &&
        !replacementPending &&
        applySurfaceEdit(() => {
          if (event.inputType === "insertLineBreak") return applyHardBreak();
          if (event.inputType === "insertParagraph") {
            const result = continueList(node, selection);
            return result ? { _tag: "ListReturned", result } : undefined;
          }
          return handleEditingShortcut(event, node, selection, current.features)
            ? { _tag: "Shortcut", inputType: event.inputType }
            : undefined;
        })
      ) {
        event.preventDefault();
        return;
      }
      if (!event.inputType.startsWith("format")) return;
      const format = nativeInlineFormats.get(event.inputType);
      if (!format || !formatEnabled(current.features, format))
        event.preventDefault();
    },
    options,
  );

  const applyRequest = (action: typeof MarkdownSurfaceAction.Type) => {
    if (!editable() || composing || replacementPending || !selection) return;
    if (action._tag === "SetCodeLanguage") {
      if (current.features?.codeLanguage === false) return;
      const block = Array.from(node.querySelectorAll("pre")).find(
        (block) => codeBlockIds.get(block) === action.id,
      );
      if (!block) return;
      // The info string needs a language token before its metadata.
      const language =
        action.language || (block.dataset.meta ? "plaintext" : "");
      if ((block.dataset.language ?? "") === language) return;
      const picker = document.activeElement;
      const previous = savedRange ?? contentsOf(block);
      // Native insertion can nest adjacent fences or lift them out of a
      // quote or list. Replace whole editor blocks to preserve their structure.
      const outer = editorBlock(node, block);
      const blocks = adjacentBlocks(
        outer,
        outer.matches("ul,ol") ? "ul,ol" : outer.localName,
      );
      const fencesIn = (root: HTMLElement) =>
        root instanceof HTMLPreElement
          ? [root]
          : [...root.querySelectorAll("pre")];
      const marker = "data-markdown-language-replacement";
      const fragment = document.createElement("div");
      for (const original of blocks) {
        const copy = original.cloneNode(true);
        if (!(copy instanceof HTMLElement)) return;
        if (original === outer) {
          const target = nodeAtPath(copy, nodePath(original, block));
          if (!(target instanceof HTMLPreElement)) return;
          if (language) target.dataset.language = language;
          else delete target.dataset.language;
        }
        // Parsing bare <pre> text consumes its first newline.
        for (const fence of fencesIn(copy)) {
          if (
            fence.firstChild instanceof Text &&
            fence.firstChild.data.startsWith("\n")
          )
            fence.firstChild.insertData(0, "\n");
        }
        copy.setAttribute(marker, "");
        fragment.append(copy);
      }
      // A live Range moves out of the original block when it is replaced.
      const point = (container: Node, offset: number) => {
        const index = blocks.findIndex((block) => block.contains(container));
        return index < 0
          ? undefined
          : { index, path: nodePath(blocks[index], container), offset };
      };
      const start = point(previous.startContainer, previous.startOffset);
      const end = point(previous.endContainer, previous.endOffset);
      node.focus({ preventScroll: true });
      const range = document.createRange();
      range.setStartBefore(blocks[0]);
      range.setEndAfter(blocks[blocks.length - 1]);
      applySurfaceEdit(() => {
        const boundary = needsEditBoundaries(node)
          ? `<hr ${editBoundary}>`
          : "";
        if (
          !replaceBlocks(
            selection,
            range,
            blocks,
            `${boundary}${fragment.innerHTML}${boundary}`,
            previous,
          )
        )
          return;
        const replacements = Array.from(
          node.querySelectorAll<HTMLElement>(`[${marker}]`),
        );
        for (const [index, replacement] of replacements.entries()) {
          replacement.removeAttribute(marker);
          const originals = fencesIn(blocks[index]);
          for (const [fenceIndex, fence] of fencesIn(replacement).entries()) {
            const id = codeBlockIds.get(originals[fenceIndex]);
            if (id !== undefined) codeBlockIds.set(fence, id);
          }
        }
        clearEditBoundaries(node);
        const restorePoint = (
          position: ReturnType<typeof point>,
          set: (container: Node, offset: number) => void,
        ) => {
          const replacement = position && replacements[position.index];
          if (!position || !replacement) return;
          const container = nodeAtPath(replacement, position.path);
          const length =
            container instanceof Text
              ? container.length
              : container.childNodes.length;
          set(container, Math.min(position.offset, length));
        };
        restorePoint(start, (container, offset) =>
          previous.setStart(container, offset),
        );
        restorePoint(end, (container, offset) =>
          previous.setEnd(container, offset),
        );
        selectRange(selection, previous);
        return { _tag: "CodeLanguageChanged" };
      });
      if (
        picker instanceof HTMLSelectElement &&
        picker.matches("[data-markdown-code-language]") &&
        wrapper?.contains(picker)
      )
        picker.focus({ preventScroll: true });
      return;
    }

    const editedLink = linkTarget;
    // Restoring focus can trigger link detection before the selection is restored.
    if (action._tag === "CloseLink" || action._tag === "SetLink") {
      applyingLink = true;
      hideLink(true);
    }
    node.focus({ preventScroll: true });
    if (savedRange && inside(savedRange)) {
      selectRange(selection, savedRange);
    } else if (!selection.rangeCount || !inside(selection.getRangeAt(0))) {
      selection.collapse(node, node.childNodes.length);
    }
    applyingLink = false;
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);

    switch (action._tag) {
      case "CloseLink":
        return;
      case "OpenLink":
        if (formatEnabled(current.features, "link"))
          openLink(range, linkAt(range), true);
        return;
      case "ToggleMenu": {
        if (!canOpenToolbarMenu(action.trigger)) return;
        if (toolbarMenu?.trigger === action.trigger) {
          closeTools();
          return;
        }
        const code = closest(range.startContainer, "code,pre");
        if (code && node.contains(code)) return;
        hideLink(true);
        slashText = undefined;
        toolbarMenu = { trigger: action.trigger, query: "" };
        syncTools();
        return;
      }
      case "InsertVariable": {
        if (!action.fromSlash && !toolbarMenu) return;
        const marker = action.fromSlash ? slashRange(range) : range;
        if (
          !marker ||
          !current.slashItems.some(
            (item) => item._tag === "Variable" && item.key === action.key,
          )
        )
          return;
        closeTools();
        selectRange(selection, marker);
        document.execCommand("insertText", false, `{{${action.key}}}`);
        break;
      }
      case "SetLink": {
        if (!editedLink || !formatEnabled(current.features, "link")) return;
        const { range: target, anchor } = editedLink;
        if (anchor && node.contains(anchor)) target.selectNodeContents(anchor);
        selectRange(selection, target);
        applyingLink = true;
        if (action.href === null) document.execCommand("unlink");
        else if (!target.collapsed) {
          document.execCommand("createLink", false, action.href);
          selection.collapseToEnd();
        } else {
          const link = document.createElement("a");
          link.setAttribute("href", action.href);
          link.textContent = action.href;
          document.execCommand("insertHTML", false, link.outerHTML);
        }
        dismissedLink = selection.rangeCount
          ? linkAt(selection.getRangeAt(0))
          : undefined;
        applyingLink = false;
        break;
      }
      case "InsertBlock": {
        const { format } = action;
        if (!formatEnabled(current.features, format)) return;
        if (toolbarMenu) closeTools();
        const marker = slashRange(range);
        if (!marker) return;
        slashText = undefined;
        selectRange(selection, marker);
        document.execCommand("insertHTML", false, blockMarkup[format]);
        break;
      }
      case "Format": {
        const { format } = action;
        if (!formatEnabled(current.features, format)) return;
        if (
          (format === "paragraph" ||
            format === "heading1" ||
            format === "heading2" ||
            format === "heading3" ||
            format === "quote") &&
          selectionTouchesList(node, range)
        ) {
          const item = listItemForTextBlock(node, range);
          if (item)
            applySurfaceEdit(() =>
              listItemToTextBlock(
                node,
                selection,
                range,
                item,
                browserCommands[format][1],
              )
                ? { _tag: "Input", inputType: "formatBlock" }
                : undefined,
            );
          return;
        }
        if (toolbarMenu) closeTools();
        if (format === "indentList" || format === "outdentList") {
          applyListDepth(format);
          return;
        }
        if (format === "bulletList" || format === "numberedList") {
          const selected = selectedListItems(node, range);
          if (
            selected &&
            listSelectionItems(
              selected.selectedLists,
              selected.firstIndex,
              selected.lastIndex,
            ).some((item) => item.querySelector(taskItemCheckbox))
          ) {
            applySurfaceEdit(() =>
              convertTaskList(
                node,
                selection,
                range,
                selected,
                format === "bulletList" ? "ul" : "ol",
              )
                ? {
                    _tag: "Input",
                    inputType:
                      format === "bulletList"
                        ? "insertUnorderedList"
                        : "insertOrderedList",
                  }
                : undefined,
            );
            return;
          }
          if (
            !selected &&
            !range.collapsed &&
            Array.from(node.querySelectorAll("input[data-markdown-task]")).some(
              (task) => range.intersectsNode(task),
            )
          )
            return;
        }
        if (format === "divider")
          document.execCommand("insertHTML", false, blockMarkup.divider);
        else if (format === "code") toggleCode(node, selection, range);
        else if (format === "taskList") toggleTaskList(node, selection);
        else if ((format !== "undo" && format !== "redo") || history[format]) {
          if (
            (format !== "bulletList" && format !== "numberedList") ||
            !wrapParagraphInList(node, selection, format)
          ) {
            const [command, argument] = browserCommands[format];
            document.execCommand(command, false, argument);
          }
        }
        break;
      }
    }
    syncTasks();
    syncSelection();
    updateHistory();
    publish();
  };

  const updateArgs = (args: MarkdownSurfaceArgs) => {
    if (remounting) return;
    const previous = current;
    current = args;
    const disabledChanged = previous.disabled !== current.disabled;
    if (
      previous.features !== current.features ||
      previous.slashItems !== current.slashItems
    ) {
      syncTools();
      syncCodeBlocks();
    }
    if (
      disabledChanged ||
      previous.headingLabels.some(
        (label, index) => label !== current.headingLabels[index],
      )
    )
      syncPlaceholders();
    if (disabledChanged || previous.taskLabel !== current.taskLabel) {
      syncTasks();
      syncCodeBlocks();
      updateHistory();
      if (!editable()) closeTools();
    }
    if (previous.value !== current.value) {
      const acknowledged = pending.indexOf(current.value);
      if (acknowledged >= 0) pending.splice(0, acknowledged + 1);
      else {
        replacementPending = true;
        if (!composing) replace();
        return;
      }
    }
    const { request } = current;
    if (request && request.serial !== previous.request?.serial)
      applyRequest(request.action);
  };

  yield* Stream.merge(
    Stream.map(changes, (args) => ({ _tag: "Args" as const, args })),
    finishedComposition,
  ).pipe(
    Stream.runForEach((change) =>
      Effect.sync(() => {
        if (remounting) return;
        if (change._tag === "Args") updateArgs(change.args);
        else {
          composing = false;
          send(Message.CompositionEnded());
          if (replacementPending) replace();
          else {
            syncSelection();
            publish({ _tag: "CompositionCommitted" });
          }
        }
      }),
    ),
  );
});
