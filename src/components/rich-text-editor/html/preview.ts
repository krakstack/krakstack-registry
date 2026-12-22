import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "@/components/effectcn/button";
import { MarkdownContent } from "@/components/markdown/html";
import { RichTextDocument } from "@/lib/rich-text/schema";
import { richTextPlainText } from "@/lib/rich-text/model";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";
import { RichTextEditor } from "./.";
import { richTextHtmlBody, richTextTypography } from "../classes";
import {
  richTextExample,
  richTextMarkdownFrame,
  richTextMarkdownPreview,
  richTextPreviewLayouts,
} from "../index.preview";

const Message = UiSchema.TaggedEnum({
  Changed: { value: RichTextDocument },
  LayoutSelected: { compact: Schema.Boolean },
});

export const Preview = Html.component({
  name: "RichTextEditorPreview",
  model: Schema.Struct({
    value: RichTextDocument,
    compact: Schema.Boolean,
  }).annotate({
    identifier: "RichTextEditorPreviewModel",
  }),
  message: Message,
}).make({
  init: () => ({
    value: richTextExample(getLocale() === "fr" ? "fr" : "en").value,
    compact: false,
  }),
  update: {
    Changed: ($, { value }) => $.evolve({ value }),
    LayoutSelected: ($, { compact }) => $.evolve({ compact }),
  },
  view: (h, { value, compact }) => {
    const example = richTextExample(getLocale() === "fr" ? "fr" : "en");
    const layouts = richTextPreviewLayouts();
    const { document, codeBlocks, headingIds } = richTextMarkdownPreview(
      value,
      example.variables,
      h.id("markdown"),
    );
    const previewLabel = m.markdown_editor_demo_preview();
    return h.div.class("space-y-4").children(
      h.div
        .attrs({ role: "group", "aria-label": layouts.label })
        .class("flex gap-1")
        .children(
          ...layouts.options.map(({ compact: option, label }) =>
            Button(h, {
              size: "sm",
              variant: compact === option ? "secondary" : "ghost",
              props: { type: "button" },
              onPress: Message.LayoutSelected({ compact: option }),
            })
              .key(label)
              .attr("aria-pressed", compact === option ? "true" : "false")
              .children(label),
          ),
        ),
      RichTextEditor(h, {
        props: { ...example, value, compact },
        onEmit: { Changed: Message.Changed },
      }),
      h.p
        .class("text-muted-foreground text-sm")
        .children(m.email_editor_demo_rich_help()),
      h.pre
        .class(
          "overflow-auto rounded-lg border p-3 text-xs whitespace-pre-wrap",
        )
        .children(
          richTextPlainText(
            value,
            Object.fromEntries(
              example.variables.map(({ key, sample }) => [key, sample]),
            ),
          ),
        ),
      h.section
        .attr("aria-label", previewLabel)
        .class("space-y-2")
        .children(
          h.div
            .attr("aria-hidden", "true")
            .class("text-sm font-medium")
            .children(previewLabel),
          MarkdownContent(h, {
            props: {
              classes: { root: richTextTypography },
              className: `${richTextMarkdownFrame} bg-background ${richTextHtmlBody}`,
              document,
              codeBlocks,
              headingIds,
              locale: example.locale,
            },
          }),
        ),
    );
  },
});
