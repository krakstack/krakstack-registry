import type { RichTextEditorClassesOverrides } from "./schema";

const richTextBody = {
  fontSize: "text-base",
  lineHeight: "leading-7",
} as const;

export const richTextReactBody = {
  ...richTextBody,
  padding: "px-2.5 py-2",
} as const;

export const richTextHtmlBody = `px-3 py-2 ${richTextBody.fontSize} ${richTextBody.lineHeight}`;

export const richTextTypography =
  "wrap-break-word [&_:is(p,h1,h2,h3,ul,ol,li,pre,blockquote,hr)]:my-0! " +
  "[&>:not(:empty)~:not(:empty)]:mt-2! [&>[data-markdown-prose]>:nth-child(n+2)]:mt-2! " +
  "[&_h1]:text-3xl! sm:[&_h1]:text-4xl! [&_h2]:text-2xl! [&_h3]:text-xl! [&_:is(h1,h2)]:font-bold! [&_h3]:font-semibold! [&_:is(h1,h2,h3)]:tracking-tight " +
  "[&_ul]:list-disc [&_ol]:list-decimal [&_:is(ul,ol)]:ps-6 " +
  "[&_a]:text-primary [&_a]:decoration-current! [&_a]:underline [&_a]:underline-offset-4 [&_a]:[font-weight:inherit]! " +
  "[&_blockquote]:rounded-none! [&_blockquote]:border-s-2! [&_blockquote]:border-border! [&_blockquote]:bg-transparent! [&_blockquote]:py-0! [&_blockquote]:ps-4! [&_blockquote]:pe-0! " +
  "[&_code:not(pre_code)]:rounded-sm! [&_code:not(pre_code)]:bg-muted [&_code:not(pre_code)]:px-1! [&_code:not(pre_code)]:py-0! [&_code:not(pre_code)]:font-mono [&_code:not(pre_code)]:text-[0.875em] " +
  "[&_ul:is([data-type=taskList],:has(>li[data-markdown-task]:first-child))]:ps-0! [&_:is(ul[data-type=taskList],li[data-markdown-task])]:list-none! " +
  "[&_[data-markdown-prose]_li[data-markdown-task]>ul:has(>li[data-markdown-task]:first-child)]:ps-6! " +
  "[&_li[data-markdown-task]_input]:accent-primary [&_li[data-markdown-task]_input]:static! [&_li[data-markdown-task]_input]:me-2!";

export const richTextEditorClasses = {
  root: "not-prose overflow-hidden has-[.tiptap:focus-visible]:ring-3",
  surface:
    `${richTextTypography} min-h-24 in-data-[compact]:min-h-16 outline-hidden aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ` +
    "[&_[data-rich-text-link-selection]]:bg-primary/20 " +
    "[&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-sm [&_pre]:leading-[1.625] " +
    "[&_ul[data-type=taskList]>li]:flex [&_ul[data-type=taskList]>li]:items-start [&_ul[data-type=taskList]>li]:gap-2 " +
    "[&_ul[data-type=taskList]>li>label]:flex [&_ul[data-type=taskList]>li>label]:h-[1lh] [&_ul[data-type=taskList]>li>label]:shrink-0 [&_ul[data-type=taskList]>li>label]:items-center " +
    "[&_ul[data-type=taskList]>li>label>input]:size-4 [&_ul[data-type=taskList]>li>label>input]:accent-primary " +
    "[&_ul[data-type=taskList]>li>div]:min-w-0 [&_ul[data-type=taskList]>li>div]:flex-1",
  toolbar:
    "flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-border bg-muted/25 p-1.5",
  toolbarGroup: "contents",
  // Center the separator in the column gap plus the button's start margin.
  toolbarDivider:
    "relative ms-2 border border-transparent before:pointer-events-none before:absolute before:start-[calc(-1.5*var(--spacing)-1.5px)] before:top-1/2 before:h-4 before:-translate-y-1/2 before:border-s before:border-border",
  variableMenu: "w-60 min-w-0 max-w-(--available-width)",
  variableToken:
    "ms-auto min-w-0 truncate font-mono text-xs text-muted-foreground",
  floatingMenu:
    "w-max max-w-[min(var(--available-width,100vw),30rem)] rounded-md border border-border bg-popover text-popover-foreground shadow-md",
  linkForm: "w-72 max-w-(--available-width) gap-2.5 p-3",
  linkField: "grid min-w-0 gap-1 font-medium leading-snug",
  linkError: "text-destructive text-xs font-normal leading-normal",
  linkActions: "flex flex-wrap items-center justify-end gap-1.5",
  unlinkButton: "me-auto text-destructive hover:text-destructive",
  editorError: "text-destructive px-3 pb-2 font-normal leading-normal",
} as const;

export const resolveRichTextEditorClasses = (
  overrides?: RichTextEditorClassesOverrides,
) => ({
  ...richTextEditorClasses,
  ...overrides,
});
