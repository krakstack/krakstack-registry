import { Schema, Struct } from "effect";
import { richTextEditorClasses } from "./classes";
import { RichTextDocument, RichTextVariable } from "@/lib/rich-text/schema";

export const RichTextEditorMessageFields = {
  bold: Schema.String,
  italic: Schema.String,
  underline: Schema.String,
  strike: Schema.String,
  code: Schema.String,
  undo: Schema.String,
  redo: Schema.String,
  link: Schema.String,
  unlink: Schema.String,
  linkUrl: Schema.String,
  apply: Schema.String,
  cancel: Schema.String,
  variable: Schema.String,
  paragraph: Schema.String,
  heading: Schema.String,
  heading1: Schema.String,
  heading2: Schema.String,
  heading3: Schema.String,
  bullet: Schema.String,
  numbered: Schema.String,
  taskList: Schema.String,
  task: Schema.String,
  quote: Schema.String,
  codeBlock: Schema.String,
  divider: Schema.String,
  indentList: Schema.String,
  outdentList: Schema.String,
  toolbar: Schema.String,
  invalid: Schema.String,
  invalidLink: Schema.String,
};
export type RichTextEditorMessages = typeof RichTextEditorCopy.Type;
const RichTextEditorCopy = Schema.Struct(RichTextEditorMessageFields);
const RichTextEditorClassesOverridesSchema = Schema.Record(
  Schema.Literals(Struct.keys(richTextEditorClasses)),
  Schema.optionalKey(Schema.String),
).annotate({ identifier: "RichTextEditorClassesOverrides" });

export type RichTextEditorClassesOverrides =
  typeof RichTextEditorClassesOverridesSchema.Type;

export const RichTextEditorFields = {
  classes: Schema.optional(RichTextEditorClassesOverridesSchema),
  value: RichTextDocument,
  label: Schema.String,
  variables: Schema.optional(Schema.Array(RichTextVariable)),
  /** Use a floating formatting menu instead of the fixed toolbar. */
  compact: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  locale: Schema.optional(Schema.String),
  messages: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.UndefinedOr(
        Schema.Struct(Struct.map(RichTextEditorMessageFields, Schema.optional)),
      ),
    ),
  ),
  className: Schema.optional(Schema.String),
  maxLength: Schema.optional(Schema.Number),
};

export const RichTextEditorPropsSchema = Schema.Struct(
  RichTextEditorFields,
).annotate({ identifier: "RichTextEditorProps" });
export type RichTextEditorSharedProps = typeof RichTextEditorPropsSchema.Type;
