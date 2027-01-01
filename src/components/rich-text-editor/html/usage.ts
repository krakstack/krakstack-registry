import { Html } from "effect/ui/html";
import {
  type EditorConfiguration,
  RichTextEditor,
  RichTextEditorEvents,
  RichTextEditorPropsSchema,
} from "@krak-stack/registry/rich-text-editor/html";

// Keep configuration callbacks stable across renders to preserve editor state.
const config: EditorConfiguration = {
  toolbar: () => ["history", "bold", "italic", "link"],
};

export const ArticleEditor = Html.component({
  name: "ArticleEditor",
  model: RichTextEditorPropsSchema.fields.value,
  message: RichTextEditorEvents,
}).make({
  init: () => ({ type: "doc", content: [{ type: "paragraph" }] }),
  update: { Changed: ($, { value }) => $.set(value) },
  view: (h, value) =>
    RichTextEditor(h, {
      ...config,
      props: { value, label: "Article body" },
      onEmit: { Changed: RichTextEditorEvents.Changed },
    }),
});
