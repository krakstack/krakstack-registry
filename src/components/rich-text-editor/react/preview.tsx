import { useId, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { MarkdownContent } from "@/components/markdown/react";
import { RichTextEditor } from "./.";
import { richTextPlainText } from "@/lib/rich-text/model";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";
import { Button } from "@/components/ui/button";
import { richTextReactBody, richTextTypography } from "../classes";
import {
  richTextExample,
  richTextMarkdownFrame,
  richTextMarkdownPreview,
  richTextPreviewLayouts,
} from "../index.preview";

export const Preview = () => {
  const example = richTextExample(getLocale() === "fr" ? "fr" : "en");
  const layouts = richTextPreviewLayouts();
  const [value, setValue] = useState<JSONContent>(example.value);
  const [compact, setCompact] = useState(false);
  const id = useId();
  const markdown = richTextMarkdownPreview(value, example.variables, id);
  const previewLabel = m.markdown_editor_demo_preview();
  return (
    <div className="space-y-4">
      <div role="group" aria-label={layouts.label} className="flex gap-1">
        {layouts.options.map(({ compact: option, label }) => (
          <Button
            key={label}
            type="button"
            size="sm"
            variant={compact === option ? "secondary" : "ghost"}
            aria-pressed={compact === option}
            onClick={() => setCompact(option)}
          >
            {label}
          </Button>
        ))}
      </div>
      <RichTextEditor
        {...example}
        compact={compact}
        value={value}
        onChange={setValue}
      />
      <p className="text-muted-foreground text-sm">
        {m.email_editor_demo_rich_help()}
      </p>
      <pre className="overflow-auto rounded-lg border p-3 text-xs whitespace-pre-wrap">
        {richTextPlainText(
          value,
          Object.fromEntries(
            example.variables.map(({ key, sample }) => [key, sample]),
          ),
        )}
      </pre>
      <section aria-label={previewLabel} className="space-y-2">
        <div aria-hidden="true" className="text-sm font-medium">
          {previewLabel}
        </div>
        <MarkdownContent
          classes={{ root: richTextTypography }}
          className={`${richTextMarkdownFrame} dark:bg-input/30 ${richTextReactBody.padding} ${richTextReactBody.fontSize} ${richTextReactBody.lineHeight}`}
          html={markdown.html}
          codeBlocks={markdown.codeBlocks}
          locale={example.locale}
        />
      </section>
    </div>
  );
};
