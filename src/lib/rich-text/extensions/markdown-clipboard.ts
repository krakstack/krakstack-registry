import { Extension, type AnyExtension } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { closeHistory } from "@tiptap/pm/history";
import { Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Schema } from "effect";
import { RichTextDocument, RichTextLink } from "../schema";
import { richTextExtensions } from "../tiptap";

const bareTaskLine = String.raw` {0,3}\[[ xX]\](?:[ \t]+[^\n]*)?(?:\n|$)`;
const bareTaskBlock = new RegExp(
  String.raw`^${bareTaskLine}(?:(?:[ \t]*\n)*${bareTaskLine})*`,
);

// Accept the checkbox lines copied from a rendered list, as well as GFM tasks.
const bareTasks = Extension.create({
  name: "bareTasks",
  markdownTokenizer: {
    name: "bareTasks",
    level: "block",
    start: (source) => source.search(/^ {0,3}\[[ xX]\](?=[ \t]|$)/m),
    tokenize: (source, _tokens, lexer) => {
      const raw = bareTaskBlock.exec(source)?.[0];
      if (!raw) return undefined;
      return {
        type: "bareTasks",
        raw,
        tokens: lexer.blockTokens(
          raw
            .replace(/^[ \t]*\n/gm, "")
            .replace(/^( {0,3})(\[[ xX]\])[ \t]*/gm, "$1- $2 "),
        ),
      };
    },
  },
  parseMarkdown: (token, helpers) => helpers.parseChildren(token.tokens ?? []),
});

const withMarkdownRendering = (extension: AnyExtension): AnyExtension => {
  switch (extension.name) {
    case "starterKit":
      return extension.extend({
        addExtensions() {
          return this.parent?.().map(withMarkdownRendering) ?? [];
        },
      });
    case "paragraph":
      return extension.extend({
        renderMarkdown(node, helpers, context) {
          const source = this.parent?.(node, helpers, context) ?? "";
          // Escape only block markers in paragraphs; the serializer handles inline escapes.
          return source
            .replace(/^( {0,3}\d{1,9})([.)])(?=[ \t]|$)/gm, "$1\\$2")
            .replace(
              /^( {0,3})(?=#{1,6}(?:[ \t]|$)|::|[-+](?:[ \t]|$)|[-=][ -=]*$)/gm,
              "$1\\",
            );
        },
      });
    case "codeBlock":
      return extension.extend({
        renderMarkdown(node, helpers) {
          const code = helpers.renderChildren(node.content ?? []);
          let length = 3;
          for (const [run] of code.matchAll(/`{3,}/g))
            length = Math.max(length, run.length + 1);
          const fence = "`".repeat(length);
          return `${fence}${node.attrs?.language ?? ""}\n${code}\n${fence}`;
        },
      });
    case "link":
      return extension.extend({
        parseMarkdown(token, helpers) {
          return Schema.is(RichTextLink)(token.href)
            ? (this.parent?.(token, helpers) ?? [])
            : helpers.parseInline(token.tokens ?? []);
        },
      });
    default:
      return extension;
  }
};

const markdown = new MarkdownManager({
  extensions: [...richTextExtensions().map(withMarkdownRendering), bareTasks],
});

export const serializeRichTextMarkdown = (value: RichTextDocument) =>
  markdown.serialize(value);

const sourceLanguages = new Set(["text", "plaintext", "md", "markdown"]);

const leadingTaskMarker = (item: Element, document: Document) => {
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest("li") !== item) return;
    const text = node.textContent ?? "";
    if (!text.trim()) continue;
    const marker = /^\s*\[([ xX\u00a0])\](?:[ \t\u00a0]+|$)/.exec(text);
    if (marker)
      return {
        node,
        remaining: text.slice(marker[0].length),
        checked: marker[1].toLowerCase() === "x",
      };
    return;
  }
};

const normalizeClipboardTasks = (html: string, document: Document) => {
  if (!/<(?:ul|ol)\b/i.test(html) || html.includes("data-pm-slice="))
    return html;

  const template = document.createElement("template");
  template.innerHTML = html;
  for (const list of template.content.querySelectorAll("ul, ol")) {
    const ordered = list.localName === "ol";
    const items = Array.from(list.children, (item) => {
      const markedTask = item.hasAttribute("data-markdown-task");
      const checkbox = item.querySelector(
        ':scope > :is(input[type="checkbox"], [role="checkbox"], .checkbox-on, .checkbox-off), :scope > :is(p, span, label) > :is(input[type="checkbox"], [role="checkbox"])',
      );
      const marker =
        ordered || checkbox || markedTask
          ? undefined
          : leadingTaskMarker(item, document);
      return {
        item,
        checkbox,
        marker,
        task:
          item.localName === "li" &&
          (markedTask || checkbox !== null || marker !== undefined),
      };
    });
    if (!items.some(({ task }) => task)) continue;

    const start = Number(list.getAttribute("start") ?? 1);
    let group: HTMLUListElement | HTMLOListElement | undefined;
    for (const [index, { item, checkbox, marker, task }] of items.entries()) {
      if (!group || (group.dataset.type === "taskList") !== task) {
        group = document.createElement(ordered && !task ? "ol" : "ul");
        if (task) group.dataset.type = "taskList";
        else if (ordered) group.setAttribute("start", String(start + index));
        list.before(group);
      }
      if (task) {
        const checked =
          item.getAttribute("data-checked") ??
          String(
            marker?.checked ??
              checkbox?.matches(
                '[checked], [aria-checked="true"], .checkbox-on',
              ) ??
              false,
          );
        checkbox?.remove();
        if (marker) marker.node.textContent = marker.remaining;
        item.setAttribute("data-type", "taskItem");
        item.setAttribute("data-checked", checked);
        const content = document.createElement("div");
        content.append(...item.childNodes);
        item.append(content);
      }
      group.append(item);
    }
    list.remove();
  }
  return template.innerHTML;
};

const isSourceText = ({ content }: Slice) => {
  const first = content.firstChild;
  if (content.childCount === 1 && first?.type.spec.code) {
    const language = first.attrs.language;
    return !language || sourceLanguages.has(language);
  }
  return content.content.every(
    (block) =>
      block.type.name === "paragraph" &&
      block.content.content.every(
        (inline) =>
          (inline.isText &&
            inline.marks.every(({ type, attrs }) => {
              if (type.name !== "link") return false;
              const url = URL.parse(inline.text ?? "");
              return url !== null && url.href === URL.parse(attrs.href)?.href;
            })) ||
          inline.type.name === "hardBreak",
      ),
  );
};

export const MarkdownClipboardExtension = Extension.create({
  name: "richTextMarkdownClipboard",
  addProseMirrorPlugins: () => {
    let pasteAsPlainText = false;
    return [
      new Plugin({
        props: {
          clipboardTextSerializer: ({ content }) => {
            let hasTasks = false;
            content.descendants((node) => {
              if (node.type.name === "taskItem") hasTasks = true;
              return !hasTasks;
            });
            return hasTasks
              ? serializeRichTextMarkdown({
                  type: "doc",
                  content: content.toJSON(),
                })
              : "";
          },
          transformPastedHTML: (html, view) =>
            normalizeClipboardTasks(html, view.dom.ownerDocument),
          transformPastedText: (text, plain) => {
            pasteAsPlainText = plain;
            return text;
          },
          handlePaste: (view, event, clipboardSlice) => {
            const plain = pasteAsPlainText;
            pasteAsPlainText = false;
            const clipboard = event.clipboardData;
            const html = clipboard?.getData("text/html");
            // ProseMirror's own clipboard HTML preserves the source document.
            const text =
              clipboard?.getData("text/markdown") ||
              ((!html ||
                (!html.includes("data-pm-slice=") &&
                  isSourceText(clipboardSlice))) &&
                clipboard?.getData("text/plain"));
            const { $from } = view.state.selection;
            if (
              plain ||
              !text ||
              $from.parent.type.spec.code ||
              $from.marks().some((mark) => mark.type.spec.code)
            )
              return false;
            let slice: Slice;
            try {
              const value = markdown.parse(text);
              const formatted = value.content?.some(
                (block) =>
                  block.type !== "paragraph" ||
                  block.content?.some(
                    (inline) => inline.type !== "text" || inline.marks?.length,
                  ),
              );
              if (!formatted || !Schema.is(RichTextDocument)(value))
                return false;
              const doc = view.state.schema.nodeFromJSON(value);
              doc.check();
              const paragraph = view.state.schema.nodes.paragraph;
              slice = new Slice(
                doc.content,
                doc.firstChild?.type === paragraph ? 1 : 0,
                doc.lastChild?.type === paragraph ? 1 : 0,
              );
            } catch {
              // Leave unsupported clipboard content to Tiptap's plain-text parser.
              return false;
            }
            const transaction = view.state.tr.replaceSelection(slice);
            if (!transaction.docChanged) return false;
            view.dispatch(
              closeHistory(transaction)
                .scrollIntoView()
                .setMeta("paste", true)
                .setMeta("uiEvent", "paste"),
            );
            // Undo the next edit separately from the paste.
            view.dispatch(closeHistory(view.state.tr));
            return true;
          },
        },
      }),
    ];
  },
});
