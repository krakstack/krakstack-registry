import { Extension, InputRule, type Extensions } from "@tiptap/core";
import Mention from "@tiptap/extension-mention";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { Plugin, Selection } from "@tiptap/pm/state";
import { Schema } from "effect";
import { RichTextDocument, RichTextLink, RichTextVariable } from "./schema";

export const richTextMention = (
  variables: () => readonly RichTextVariable[] = () => [],
) =>
  Mention.configure({
    deleteTriggerWithBackspace: true,
    HTMLAttributes: {
      class: "rounded bg-primary/10 px-1 font-mono text-primary",
      contenteditable: "false",
    },
    renderText: ({ node }) => `{{${node.attrs.id}}}`,
    renderHTML: ({ node }) => {
      const id = Schema.decodeUnknownSync(RichTextVariable.fields.key)(
        node.attrs.id,
      );
      const label =
        variables().find((variable) => variable.key === id)?.label ??
        node.attrs.label ??
        id;
      return [
        "span",
        {
          "data-type": "mention",
          "data-id": id,
          contenteditable: "false",
          class: "rounded bg-primary/10 px-1 font-mono text-primary",
        },
        `{{${label}}}`,
      ];
    },
    suggestion: { items: () => [] },
  });

const RichTextTaskItem = TaskItem.extend({
  // Handle empty items before Tiptap's list keymap undoes the input rule.
  priority: 101,
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Backspace: () => {
        const { empty, $from } = this.editor.state.selection;
        const itemDepth = $from.depth - 1;
        if (
          !empty ||
          $from.parent.type.name !== "paragraph" ||
          $from.parent.content.size !== 0 ||
          itemDepth < 2
        ) {
          return false;
        }

        const item = $from.node(itemDepth);
        if (item.type !== this.type || item.childCount !== 1) return false;

        const listDepth = itemDepth - 1;
        if ($from.node(listDepth).childCount === 1) {
          return this.editor.commands.liftListItem(this.type);
        }

        const itemStart = $from.before(itemDepth);
        const direction = $from.index(listDepth) > 0 ? -1 : 1;
        return this.editor.commands.command(({ tr }) => {
          tr.delete(itemStart, itemStart + item.nodeSize);
          tr.setSelection(Selection.near(tr.doc.resolve(itemStart), direction));
          return true;
        });
      },
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\[ ?\] $/,
        handler: ({ state, range, chain }) => {
          const $start = state.doc.resolve(range.from);
          const itemDepth = $start.depth - 1;
          if (
            itemDepth < 2 ||
            $start.parent.type.name !== "paragraph" ||
            $start.index(itemDepth) !== 0 ||
            $start.node(itemDepth - 1).type.name !== "bulletList"
          ) {
            return null;
          }

          // StarterKit has already turned the typed "- " into a bullet list.
          if (!chain().deleteRange(range).toggleTaskList().run()) return null;
        },
      }),
      ...(this.parent?.() ?? []),
    ];
  },
});

/** Standard Tiptap nodes and marks; no custom block grammar or JSON conversion. */
export const richTextExtensions = ({
  variables = () => [],
  taskLabel,
}: {
  variables?: () => readonly RichTextVariable[];
  taskLabel?: () => string;
} = {}): Extensions => [
  StarterKit.configure({
    link: {
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      isAllowedUri: (url) => Schema.is(RichTextLink)(url),
    },
    undoRedo: { depth: 100 },
    heading: { levels: [1, 2, 3] },
  }),
  TaskList,
  RichTextTaskItem.configure({
    nested: true,
    ...(taskLabel && { a11y: { checkboxLabel: taskLabel } }),
  }),
  richTextMention(variables),
];

/** Reject unsafe boundary values and optional text limits without changing JSON. */
export const richTextValidation = ({
  maxLength,
  onInvalid,
}: {
  maxLength: () => number | undefined;
  onInvalid: (invalid: boolean) => void;
}) =>
  Extension.create({
    name: "richTextValidation",
    addProseMirrorPlugins: () => [
      new Plugin({
        filterTransaction: (transaction) => {
          if (!transaction.docChanged) return true;
          const limit = maxLength();
          const text = transaction.doc.textBetween(
            0,
            transaction.doc.content.size,
            "\n",
            (node) =>
              node.type.name === "mention" ? `{{${node.attrs.id}}}` : "",
          );
          const valid =
            Schema.is(RichTextDocument)(transaction.doc.toJSON()) &&
            (limit === undefined || text.length <= limit);
          onInvalid(!valid);
          return valid;
        },
      }),
    ],
  });
