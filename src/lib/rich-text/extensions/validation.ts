import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Schema } from "effect";
import { RichTextDocument } from "../schema";

export type ValidationOptions = {
  maxLength?: number | (() => number | undefined);
  onInvalid?: (invalid: boolean) => void;
};

const isDocument = Schema.is(RichTextDocument);

export const ValidationExtension = Extension.create<ValidationOptions>({
  name: "richTextValidation",
  addProseMirrorPlugins() {
    const { maxLength, onInvalid } = this.options;
    return [
      new Plugin({
        filterTransaction: ({ docChanged, doc }) => {
          if (!docChanged) return true;
          const limit =
            typeof maxLength === "function" ? maxLength() : maxLength;
          const valid =
            isDocument(doc.toJSON()) &&
            (limit === undefined ||
              doc.textBetween(0, doc.content.size, "\n", (node) =>
                node.type.name === "mention" ? `{{${node.attrs.id}}}` : "",
              ).length <= limit);
          onInvalid?.(!valid);
          return valid;
        },
      }),
    ];
  },
});
