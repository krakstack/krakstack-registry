import Mention, { type MentionOptions } from "@tiptap/extension-mention";
import { Schema } from "effect";
import { RichTextVariable } from "../schema";

const decodeKey = Schema.decodeUnknownSync(RichTextVariable.fields.key);

type Variables = readonly RichTextVariable[];
export type VariableOptions = MentionOptions & {
  variables: Variables | (() => Variables);
};

// Keep Mention's node name and attributes for existing JSON and clipboard data.
export const VariableExtension = Mention.extend<VariableOptions>({
  addOptions() {
    return {
      ...Mention.options,
      variables: [],
      deleteTriggerWithBackspace: true,
      HTMLAttributes: {
        class: "rounded bg-primary/10 px-1 font-mono text-primary",
        contenteditable: "false",
      },
      renderText: ({ node }) => `{{${node.attrs.id}}}`,
      suggestion: { items: () => [] },
    };
  },
  renderHTML({ node }) {
    const id = decodeKey(node.attrs.id);
    const { variables, HTMLAttributes } = this.options;
    const items = typeof variables === "function" ? variables() : variables;
    const label =
      items.find((item) => item.key === id)?.label ?? node.attrs.label ?? id;
    return [
      "span",
      { ...HTMLAttributes, "data-type": this.name, "data-id": id },
      `{{${label}}}`,
    ];
  },
});
