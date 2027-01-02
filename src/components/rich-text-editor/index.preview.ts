import { Schema } from "effect";
import type { JSONContent } from "@tiptap/core";
import { compileMarkdown } from "@/components/markdown/server";
import { serializeRichTextMarkdown } from "@/lib/rich-text/extensions/markdown-clipboard";
import { RichTextVariable } from "@/lib/rich-text/schema";
import { m } from "@/paraglide/messages";
import type {
  RichTextEditorMessages,
  RichTextEditorSharedProps,
} from "./schema";
import { richTextFromString } from "@/lib/rich-text/model";

const decodeVariableKey = Schema.decodeUnknownSync(RichTextVariable.fields.key);

export const richTextMarkdownFrame =
  "not-prose min-w-0 rounded-md border border-input text-foreground";

const toMarkdownNode = (
  node: JSONContent,
  variables: readonly RichTextVariable[],
): JSONContent => {
  // Markdown has no native underline; keep the text without emitting raw HTML.
  const marks = node.marks?.filter((mark) => mark.type !== "underline");
  if (node.type === "mention") {
    const key = decodeVariableKey(node.attrs?.id);
    const sample = variables.find((variable) => variable.key === key)?.sample;
    return {
      type: "text",
      text: sample ?? `{{${key}}}`,
      ...(marks && { marks }),
    };
  }
  return {
    ...node,
    ...(marks && { marks }),
    ...(node.content && {
      content: node.content.map((child) => toMarkdownNode(child, variables)),
    }),
  };
};

export const richTextMarkdownPreview = (
  value: JSONContent,
  variables: readonly RichTextVariable[],
  id: string,
) =>
  compileMarkdown(serializeRichTextMarkdown(toMarkdownNode(value, variables)), {
    headingIdPrefix: `rich-text-preview-${id}-`,
    allowTabs: false,
  });

export const richTextPreviewLayouts = () => ({
  label: m.markdown_editor_demo_mode(),
  options: [
    { compact: false, label: m.markdown_editor_demo_standard() },
    { compact: true, label: m.markdown_editor_demo_compact() },
  ],
});

export const richTextExample = (locale: "en" | "fr") =>
  ({
    locale,
    label: m.email_editor_demo_rich_label(),
    messages: { [locale]: editorMessages(locale) },
    value: richTextFromString(m.email_composer_demo_body({}, { locale })),
    variables: [
      {
        key: "firstName",
        label: m.email_editor_demo_user_variable({}, { locale }),
        type: "text",
        sample: "Alex",
      },
    ],
  }) satisfies RichTextEditorSharedProps;

export const editorMessages = (
  locale: "en" | "fr",
): Partial<RichTextEditorMessages> => ({
  bold: m.rich_text_bold({}, { locale }),
  italic: m.rich_text_italic({}, { locale }),
  underline: m.rich_text_underline({}, { locale }),
  undo: m.rich_text_undo({}, { locale }),
  redo: m.rich_text_redo({}, { locale }),
  link: m.rich_text_link({}, { locale }),
  unlink: m.rich_text_unlink({}, { locale }),
  linkUrl: m.rich_text_link_url({}, { locale }),
  apply: m.rich_text_apply({}, { locale }),
  cancel: m.rich_text_cancel({}, { locale }),
  variable: m.rich_text_variable({}, { locale }),
  paragraph: m.rich_text_paragraph({}, { locale }),
  bullet: m.rich_text_bullet({}, { locale }),
  numbered: m.rich_text_numbered({}, { locale }),
  toolbar: m.rich_text_toolbar({}, { locale }),
  invalid: m.rich_text_invalid({}, { locale }),
  invalidLink: m.rich_text_invalid_link({}, { locale }),
});
