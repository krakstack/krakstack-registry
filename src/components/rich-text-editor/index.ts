import { Effect, Queue, Schema, Stream, Struct } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Positioning } from "effect/ui/kit";
import {
  Editor,
  Extension,
  getMarkRange,
  posToDOMRect,
  type Command,
  type EditorOptions,
  type Extensions,
} from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { EditorState, Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { MarkdownClipboardExtension } from "@/lib/rich-text/extensions/markdown-clipboard";
import { ValidationExtension } from "@/lib/rich-text/extensions/validation";
import {
  RichTextDocument,
  RichTextLink,
  type RichTextVariable,
} from "@/lib/rich-text/schema";
import { richTextExtensions } from "@/lib/rich-text/tiptap";
import {
  RichTextEditorFields,
  RichTextEditorPropsSchema,
  type RichTextEditorMessages,
  type RichTextEditorSharedProps,
} from "./schema";

const defaultMessages = {
  en: {
    bold: "Bold",
    italic: "Italic",
    underline: "Underline",
    strike: "Strikethrough",
    code: "Inline code",
    undo: "Undo",
    redo: "Redo",
    link: "Link",
    unlink: "Unlink",
    linkUrl: "Link URL",
    apply: "Apply",
    cancel: "Cancel",
    variable: "Insert variable",
    paragraph: "Paragraph",
    heading: "Heading",
    heading1: "Heading 1",
    heading2: "Heading 2",
    heading3: "Heading 3",
    bullet: "Bulleted list",
    numbered: "Numbered list",
    taskList: "Task list",
    task: "Toggle task",
    quote: "Quote",
    codeBlock: "Code block",
    divider: "Divider",
    indentList: "Indent list item",
    outdentList: "Outdent list item",
    toolbar: "Text formatting",
    invalid: "The content is too long or contains an unsupported value.",
    invalidLink: "Enter a web link, page path, or mailto link.",
  },
  fr: {
    bold: "Gras",
    italic: "Italique",
    underline: "Souligné",
    strike: "Barré",
    code: "Code en ligne",
    undo: "Annuler",
    redo: "Rétablir",
    link: "Lien",
    unlink: "Dissocier",
    linkUrl: "URL du lien",
    apply: "Appliquer",
    cancel: "Annuler",
    variable: "Insérer une variable",
    paragraph: "Paragraphe",
    heading: "Titre",
    heading1: "Titre 1",
    heading2: "Titre 2",
    heading3: "Titre 3",
    bullet: "Liste à puces",
    numbered: "Liste numérotée",
    taskList: "Liste de tâches",
    task: "Basculer la tâche",
    quote: "Citation",
    codeBlock: "Bloc de code",
    divider: "Séparateur",
    indentList: "Indenter l’élément de liste",
    outdentList: "Désindenter l’élément de liste",
    toolbar: "Mise en forme",
    invalid:
      "Le contenu est trop long ou contient une valeur non prise en charge.",
    invalidLink: "Saisissez un lien web, un chemin de page ou un lien mailto.",
  },
} satisfies Record<"en" | "fr", RichTextEditorMessages>;

export const richTextEditorMessages = (
  locale: string,
  messages?: RichTextEditorSharedProps["messages"],
) => {
  const defaults = locale.startsWith("fr")
    ? defaultMessages.fr
    : defaultMessages.en;
  const overrides = {
    ...messages?.[locale.split("-")[0] ?? locale],
    ...messages?.[locale],
  };
  return {
    ...defaults,
    ...overrides,
    heading2: overrides.heading2 ?? overrides.heading ?? defaults.heading2,
  };
};

export const richTextBlocks = [
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "bullet",
  "numbered",
  "taskList",
  "quote",
  "codeBlock",
  "divider",
] as const;
export const richTextMarks = [
  "bold",
  "italic",
  "strike",
  "code",
  "underline",
] as const;
export const richTextListDepth = ["indentList", "outdentList"] as const;

type BlockFormat = (typeof richTextBlocks)[number];
const headingLevels: Partial<Record<BlockFormat, 1 | 2 | 3>> = {
  heading1: 1,
  heading2: 2,
  heading3: 3,
};
const HeadingOptions = Schema.Struct({
  levels: Schema.Array(Schema.Literals([1, 2, 3, 4, 5, 6])),
}).annotate({ identifier: "RichTextHeadingOptions" });
const blockNodes = {
  paragraph: "paragraph",
  heading1: "heading",
  heading2: "heading",
  heading3: "heading",
  bullet: "bulletList",
  numbered: "orderedList",
  taskList: "taskList",
  quote: "blockquote",
  codeBlock: "codeBlock",
  divider: "horizontalRule",
} satisfies Record<BlockFormat, string>;

export const EditorAction = UiSchema.TaggedEnum({
  Custom: { id: Schema.String },
  Format: {
    kind: Schema.Literals([
      ...richTextMarks,
      ...richTextBlocks,
      ...richTextListDepth,
      "undo",
      "redo",
      "unlink",
    ]),
  },
  Insert: { key: Schema.String },
  Link: { href: RichTextLink },
}).annotate({ identifier: "RichTextEditorAction" });

export const EditorStatus = Schema.Struct({
  disabledActions: Schema.optional(Schema.Array(Schema.String)),
  ready: Schema.Boolean,
  undo: Schema.Boolean,
  redo: Schema.Boolean,
  marks: Schema.Array(Schema.Literals(richTextMarks)),
  blocks: Schema.Array(Schema.Literals(richTextBlocks)),
  available: Schema.Array(
    Schema.Literals([...richTextMarks, ...richTextBlocks, "link"]),
  ),
  indentList: Schema.Boolean,
  outdentList: Schema.Boolean,
  href: Schema.NullOr(Schema.String),
}).annotate({ identifier: "RichTextEditorStatus" });

const MenuAnchor = Schema.NullOr(
  Schema.Struct({
    from: Schema.Int,
    to: Schema.Int,
    rect: Positioning.Rect,
  }),
).annotate({ identifier: "RichTextMenuAnchor" });

export const RichTextEditorEvents = UiSchema.TaggedEnum({
  Changed: { value: RichTextDocument },
}).annotate({ identifier: "RichTextEditorEvents" });

export const RichTextEditorMessage = UiSchema.TaggedEnum({
  Changed: { value: RichTextDocument },
  Status: { status: EditorStatus },
  Invalid: { invalid: Schema.Boolean },
  Replaced: {},
  ToolbarHidden: {},
  MenuMoved: { anchor: MenuAnchor },
  DismissMenu: {},
  SetVariableOpen: { open: Schema.Boolean },
  OpenLink: {},
  EditLink: { link: Schema.String },
  ApplyLink: {},
  CloseLink: {},
  Action: { action: EditorAction },
}).annotate({ identifier: "RichTextEditorMessage" });

type Message = typeof RichTextEditorMessage.Type;
type Event = typeof RichTextEditorEvents.Type;
type Action = typeof EditorAction.Type;
type EditorStatus = typeof EditorStatus.Type;
type Format = Extract<Action, { _tag: "Format" }>["kind"];

const EditorRequest = Schema.NullOr(
  Schema.Struct({ serial: Schema.Int, action: EditorAction }),
).annotate({ identifier: "RichTextEditorRequest" });

export const richTextEditorOptions = {
  name: "RichTextEditor",
  props: RichTextEditorPropsSchema,
  model: Schema.Struct({
    status: EditorStatus,
    invalid: Schema.Boolean,
    menuAnchor: MenuAnchor,
    menuDismissed: Schema.Boolean,
    variableOpen: Schema.Boolean,
    linkOpen: Schema.Boolean,
    link: Schema.String,
    linkError: Schema.Boolean,
    request: EditorRequest,
  }).annotate({ identifier: "RichTextEditorModel" }),
  message: RichTextEditorMessage,
  events: RichTextEditorEvents,
  restore: false,
} as const;

type Model = typeof richTextEditorOptions.model.Type;

export const richTextFormat = (kind: Format) =>
  RichTextEditorMessage.Action({ action: EditorAction.Format({ kind }) });

export const richTextMarkToggled = (
  status: EditorStatus,
  value: readonly string[],
) => {
  const kind = richTextMarks.find(
    (mark) => status.marks.includes(mark) !== value.includes(mark),
  );
  return kind && richTextFormat(kind);
};

export const richTextToolbar = (status: EditorStatus) => ({
  marks: richTextMarks.filter((mark) => status.available.includes(mark)),
  blocks: richTextBlocks.filter((block) => status.available.includes(block)),
  link: status.available.includes("link"),
  listDepth: status.available.some(
    (kind) => kind === "bullet" || kind === "numbered" || kind === "taskList",
  )
    ? richTextListDepth
    : [],
});

export const richTextLinkKey = (key: string) =>
  key === "Enter"
    ? RichTextEditorMessage.ApplyLink()
    : key === "Escape"
      ? RichTextEditorMessage.CloseLink()
      : undefined;

const sameStatus = Schema.toEquivalence(EditorStatus);
const sameAnchor = Schema.toEquivalence(MenuAnchor);

const editorRequest = (model: Model, action: Action) => ({
  serial: (model.request?.serial ?? 0) + 1,
  action,
});

const update: (
  context: Component.Update<Model, Message, Event, RichTextEditorSharedProps>,
  message: Message,
) => Model | Component.Step<Model, Message, Event> = Component.define(
  richTextEditorOptions,
).update({
  Changed: ($, { value }) =>
    $.props.disabled
      ? $.model
      : $.set($.model).emit(RichTextEditorEvents.Changed({ value })),
  Status: ($, { status }) =>
    sameStatus($.model.status, status) ? $.model : $.evolve({ status }),
  Invalid: ($, { invalid }) =>
    $.model.invalid === invalid ? $.model : $.evolve({ invalid }),
  Replaced: ($) =>
    $.evolve({
      invalid: false,
      variableOpen: false,
      linkOpen: false,
      menuAnchor: null,
      menuDismissed: false,
    }),
  ToolbarHidden: ($) =>
    $.evolve({
      variableOpen: false,
      linkOpen: false,
      menuAnchor: null,
      menuDismissed: false,
    }),
  MenuMoved: ($, { anchor }) => {
    const previous = $.model.menuAnchor;
    if (!$.props.compact || sameAnchor(previous, anchor)) return $.model;
    return $.evolve({
      menuAnchor: anchor,
      menuDismissed:
        $.model.menuDismissed &&
        previous?.from === anchor?.from &&
        previous?.to === anchor?.to,
    });
  },
  DismissMenu: ($) =>
    $.evolve({ menuDismissed: true, linkOpen: false, variableOpen: false }),
  SetVariableOpen: ($, { open }) =>
    $.evolve({ variableOpen: !$.props.disabled && open }),
  OpenLink: ($) =>
    $.props.disabled || $.model.linkOpen
      ? $.model
      : $.evolve({
          linkOpen: true,
          link: $.model.status.href ?? "",
          linkError: false,
        }),
  EditLink: ($, { link }) => $.evolve({ link }),
  ApplyLink: ($) => {
    if ($.props.disabled) return $.model;
    const { link } = $.model;
    return Schema.is(RichTextLink)(link)
      ? $.evolve({
          linkOpen: false,
          request: editorRequest($.model, EditorAction.Link({ href: link })),
        })
      : $.evolve({ linkError: true });
  },
  CloseLink: ($) => $.evolve({ linkOpen: false }),
  Action: ($, { action }) =>
    $.props.disabled
      ? $.model
      : $.evolve({
          linkOpen:
            action._tag === "Format" && action.kind === "unlink"
              ? false
              : $.model.linkOpen,
          request: editorRequest($.model, action),
        }),
});

export const richTextEditorBehaviours = {
  init: (): typeof richTextEditorOptions.model.Type => ({
    status: {
      ready: false,
      undo: false,
      redo: false,
      marks: [],
      blocks: [],
      available: [...richTextMarks, ...richTextBlocks, "link"],
      indentList: false,
      outdentList: false,
      href: null,
    },
    invalid: false,
    menuAnchor: null,
    menuDismissed: false,
    variableOpen: false,
    linkOpen: false,
    link: "",
    linkError: false,
    request: null,
  }),
  update,
  onPropsChange: (
    props: RichTextEditorSharedProps,
    previous: RichTextEditorSharedProps,
  ) =>
    props.compact !== previous.compact || (props.disabled && !previous.disabled)
      ? RichTextEditorMessage.ToolbarHidden()
      : undefined,
};

export const RichTextEditorSurface = Schema.Struct({
  props: Schema.Struct(
    Struct.pick(RichTextEditorFields, [
      "value",
      "label",
      "variables",
      "disabled",
      "maxLength",
      "compact",
    ]),
  ),
  request: EditorRequest,
  invalid: Schema.Boolean,
  errorId: Schema.String,
  contentClass: Schema.String,
  taskLabel: Schema.String,
  menuOpen: Schema.Boolean,
  linkOpen: Schema.Boolean,
}).annotate({ identifier: "RichTextEditorSurface" });

type Surface = typeof RichTextEditorSurface.Type;
type Send = (message: Message) => void;
export type RichTextEditorExtensions = (
  defaults: Extensions,
  variables: () => readonly RichTextVariable[],
) => Extensions;

export type CustomEditorAction = {
  id: string;
  command: Command;
};

export const defaultToolbar = [
  "history",
  "marks",
  "variable",
  "link",
  "blocks",
  "listDepth",
] as const;

type ToolbarFormat = Exclude<Format, "unlink">;
export type ToolbarAction<Icon> = CustomEditorAction & {
  label: string;
  icon: Icon;
};
export type ToolbarItem<Icon> =
  (typeof defaultToolbar)[number] | ToolbarFormat | ToolbarAction<Icon>;
export type EditorConfiguration<Icon> = {
  extensions?: Extensions | RichTextEditorExtensions;
  toolbar?: (
    defaults: readonly ToolbarItem<Icon>[],
  ) => readonly ToolbarItem<Icon>[];
};

export const resolveToolbar = <Icon>(
  toolbar?: EditorConfiguration<Icon>["toolbar"],
) => {
  const items: readonly ToolbarItem<Icon>[] =
    toolbar?.(defaultToolbar) ?? defaultToolbar;
  return { items, actions: items.filter((item) => typeof item !== "string") };
};

export type ToolbarButtonOptions = {
  pressed?: boolean | undefined;
  blocked?: boolean;
  divided?: boolean;
};
export type ToolbarControl<Icon> =
  | { kind: "marks" | "variable" | "link" }
  | {
      kind: "group";
      key: string;
      buttons: { format: ToolbarFormat; options: ToolbarButtonOptions }[];
    }
  | {
      kind: "custom";
      action: ToolbarAction<Icon>;
      divided: boolean;
      blocked: boolean;
    };

export const toolbarControls = <Icon>(
  items: readonly ToolbarItem<Icon>[],
  status: EditorStatus,
  tools: ReturnType<typeof richTextToolbar>,
  hasVariables: boolean,
) => {
  const controls: ToolbarControl<Icon>[] = [];
  const button = (format: ToolbarFormat, divided = false) => {
    switch (format) {
      case "undo":
      case "redo":
      case "indentList":
      case "outdentList":
        return { format, options: { blocked: !status[format], divided } };
      default:
        if (status.available.includes(format)) {
          const pressed =
            format === "divider"
              ? undefined
              : [...status.marks, ...status.blocks].includes(format);
          return { format, options: { pressed, divided } };
        }
    }
  };
  const group = (
    key: string,
    formats: readonly ToolbarFormat[],
    divided = false,
  ) => {
    const buttons = formats
      .map((format, index) => button(format, divided && index === 0))
      .filter((value) => value !== undefined);
    if (buttons.length) controls.push({ kind: "group", key, buttons });
  };
  for (const item of items) {
    if (typeof item !== "string") {
      const previous = controls.at(-1);
      controls.push({
        kind: "custom",
        action: item,
        divided: !!previous && previous.kind !== "custom",
        blocked: !!status.disabledActions?.includes(item.id),
      });
      continue;
    }
    switch (item) {
      case "history":
        group(item, ["undo", "redo"]);
        break;
      case "marks":
        if (tools.marks.length) controls.push({ kind: item });
        break;
      case "variable":
        if (hasVariables) controls.push({ kind: item });
        break;
      case "link":
        if (tools.link) controls.push({ kind: item });
        break;
      case "blocks":
      case "listDepth":
        group(item, tools[item], true);
        break;
      default:
        group(item, [item]);
    }
  }
  return controls;
};

const replacementMeta = "krakstackExternalReplacement";
const emptyVariables: readonly RichTextVariable[] = [];
const variablesFor = (props: Surface["props"]) =>
  props.variables ?? emptyVariables;
const decodeDocument = Schema.decodeSync(RichTextDocument);

const replaceRichText = (editor: Editor, value: Surface["props"]["value"]) => {
  const doc = editor.schema.nodeFromJSON(decodeDocument(value));
  doc.check();
  if (editor.state.doc.eq(doc)) return;
  editor.view.updateState(
    EditorState.create({
      schema: editor.schema,
      doc,
      plugins: editor.state.plugins,
    }),
  );
  editor.view.dispatch(editor.state.tr.setMeta(replacementMeta, true));
};

const refreshMentionLabels = (
  editor: Editor,
  variables: readonly RichTextVariable[],
) => {
  for (const chip of editor.view.dom.querySelectorAll(
    '[data-type="mention"]',
  )) {
    const key = chip.getAttribute("data-id");
    const text = `{{${variables.find((variable) => variable.key === key)?.label ?? key}}}`;
    if (chip.textContent !== text) chip.textContent = text;
  }
};

const listItemType = (editor: Editor) =>
  editor.isActive("taskItem") ? "taskItem" : "listItem";

export const sendRichTextEditorStatus = (
  editor: Editor,
  send: Send,
  actions: readonly CustomEditorAction[] = [],
) => {
  const can = editor.can();
  const listItem = listItemType(editor);
  const hasListItem = editor.schema.nodes[listItem] !== undefined;
  const headingOptions: unknown = editor.extensionManager.extensions.find(
    ({ name }) => name === "heading",
  )?.options;
  const levels = Schema.is(HeadingOptions)(headingOptions)
    ? headingOptions.levels
    : undefined;
  const blocks = richTextBlocks.filter((block) => {
    const level = headingLevels[block];
    return (
      editor.schema.nodes[blockNodes[block]] &&
      (!level || !levels || levels.includes(level))
    );
  });
  const activeBlocks = blocks.filter((block) => {
    if (block === "divider") return false;
    const level = headingLevels[block];
    return editor.isActive(blockNodes[block], level ? { level } : undefined);
  });
  send(
    RichTextEditorMessage.Status({
      status: {
        ready: true,
        disabledActions: actions
          .filter((item) => !can.command(item.command))
          .map((item) => item.id),
        undo: can.undo?.() ?? false,
        redo: can.redo?.() ?? false,
        marks: richTextMarks.filter((mark) => editor.isActive(mark)),
        blocks:
          activeBlocks.length > 1
            ? activeBlocks.filter((block) => block !== "paragraph")
            : activeBlocks,
        available: [
          ...richTextMarks.filter((mark) => editor.schema.marks[mark]),
          ...blocks,
          ...(editor.schema.marks.link ? ["link" as const] : []),
        ],
        indentList: hasListItem && (can.sinkListItem?.(listItem) ?? false),
        outdentList: hasListItem && (can.liftListItem?.(listItem) ?? false),
        href: editor.getAttributes("link").href ?? null,
      },
    }),
  );
};

const runEditorAction = (
  editor: Editor,
  action: Exclude<Action, { _tag: "Custom" }>,
  variables: readonly RichTextVariable[],
) => {
  if (!editor.isEditable) return;
  if (action._tag === "Insert") {
    const variable = variables.find(({ key }) => key === action.key);
    if (!variable) return;
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor
      .chain()
      .focus()
      .insertContent({
        type: "mention",
        attrs: { id: variable.key, label: variable.label },
      })
      .run();
    editor.view.dispatch(closeHistory(editor.state.tr));
    return;
  }
  const chain = editor.chain().focus();
  if (action._tag === "Link") {
    chain.extendMarkRange("link").setLink({ href: action.href }).run();
    return;
  }
  switch (action.kind) {
    case "bold":
      chain.toggleBold().run();
      break;
    case "italic":
      chain.toggleItalic().run();
      break;
    case "underline":
      chain.toggleUnderline().run();
      break;
    case "strike":
      chain.toggleStrike().run();
      break;
    case "code":
      chain.toggleCode().run();
      break;
    case "undo":
      chain.undo().run();
      break;
    case "redo":
      chain.redo().run();
      break;
    case "bullet":
      chain.toggleBulletList().run();
      break;
    case "numbered":
      chain.toggleOrderedList().run();
      break;
    case "taskList":
      chain.toggleTaskList().run();
      break;
    case "quote":
      chain.toggleBlockquote().run();
      break;
    case "codeBlock":
      chain.toggleCodeBlock().run();
      break;
    case "divider":
      chain.setHorizontalRule().run();
      break;
    case "indentList":
      chain.sinkListItem(listItemType(editor)).run();
      break;
    case "outdentList":
      chain.liftListItem(listItemType(editor)).run();
      break;
    case "heading1":
      chain.clearNodes().setHeading({ level: 1 }).run();
      break;
    case "heading2":
      chain.clearNodes().setHeading({ level: 2 }).run();
      break;
    case "heading3":
      chain.clearNodes().setHeading({ level: 3 }).run();
      break;
    case "paragraph":
      chain.clearNodes().setParagraph().run();
      break;
    case "unlink":
      chain.extendMarkRange("link").unsetLink().run();
      break;
  }
};

const richTextFormattingExtension = (readSurface: () => Surface, send: Send) =>
  Extension.create({
    name: "richTextFormatting",
    addProseMirrorPlugins() {
      const editor = this.editor;
      return [
        new Plugin({
          props: {
            decorations: (state) => {
              if (!readSurface().linkOpen) return null;
              // The URL field takes focus, so paint the editor's selection separately.
              const selection = state.selection;
              const range = selection.empty
                ? getMarkRange(selection.$from, state.schema.marks.link)
                : selection;
              if (!range) return null;
              return DecorationSet.create(state.doc, [
                Decoration.inline(range.from, range.to, {
                  "data-rich-text-link-selection": "",
                }),
              ]);
            },
            handleKeyDown: (_view, event) => {
              if (event.key !== "Escape" || !readSurface().menuOpen)
                return false;
              event.stopPropagation();
              send(RichTextEditorMessage.DismissMenu());
              return true;
            },
          },
          view: (view) => {
            const window = view.dom.ownerDocument.defaultView;
            if (!window) return {};
            const listeners = new window.AbortController();
            let frame = 0;
            let selectingPointer: number | null = null;
            let previous: typeof MenuAnchor.Type = null;
            const showAt = (anchor: typeof MenuAnchor.Type) => {
              if (sameAnchor(previous, anchor)) return;
              previous = anchor;
              send(RichTextEditorMessage.MenuMoved({ anchor }));
            };
            const measure = () => {
              frame = 0;
              const { compact } = readSurface().props;
              if (
                !compact ||
                !editor.isEditable ||
                view.composing ||
                selectingPointer !== null
              )
                return;
              if (!view.hasFocus() && !previous) return;
              const { from, to, empty, $from } = view.state.selection;
              const emptyTopLevelParagraph =
                $from.depth === 1 &&
                $from.parent.type.name === "paragraph" &&
                $from.parent.content.size === 0;
              const rect =
                !empty || emptyTopLevelParagraph
                  ? posToDOMRect(view, from, to)
                  : null;
              const anchor = rect
                ? {
                    from,
                    to,
                    rect: {
                      x: rect.x,
                      y: rect.y,
                      width: rect.width,
                      height: rect.height,
                    },
                  }
                : null;
              showAt(anchor);
            };
            const update = () => {
              const { compact, disabled } = readSurface().props;
              if (!compact || disabled) {
                previous = null;
                selectingPointer = null;
                return;
              }
              if (!frame && selectingPointer === null)
                frame = window.requestAnimationFrame(measure);
            };
            // Opening while the pointer is down lets that gesture dismiss the popover.
            const startSelection = (event: PointerEvent) => {
              if (
                event.button !== 0 ||
                !event.isPrimary ||
                !readSurface().props.compact
              )
                return;
              selectingPointer = event.pointerId;
              showAt(null);
            };
            const finishSelection = (event: PointerEvent) => {
              if (event.pointerId !== selectingPointer) return;
              selectingPointer = null;
              update();
            };
            const dismissOnScroll = () => {
              if (readSurface().menuOpen)
                send(RichTextEditorMessage.DismissMenu());
            };
            const { signal } = listeners;
            view.dom.addEventListener("pointerdown", startSelection, {
              signal,
            });
            window.addEventListener("pointerup", finishSelection, {
              capture: true,
              signal,
            });
            window.addEventListener("pointercancel", finishSelection, {
              capture: true,
              signal,
            });
            window.addEventListener(
              "blur",
              () => {
                selectingPointer = null;
              },
              { signal },
            );
            view.dom.addEventListener("focus", update, { signal });
            view.dom.addEventListener("compositionend", update, { signal });
            window.addEventListener(
              "scroll",
              ({ target }) => {
                if (
                  target === window ||
                  (target instanceof window.Node && target.contains(view.dom))
                )
                  dismissOnScroll();
              },
              { capture: true, signal },
            );
            window.addEventListener("resize", update, { signal });
            window.visualViewport?.addEventListener("resize", update, {
              signal,
            });
            window.visualViewport?.addEventListener("scroll", dismissOnScroll, {
              signal,
            });
            return {
              update,
              destroy: () => {
                listeners.abort();
                window.cancelAnimationFrame(frame);
              },
            };
          },
        }),
      ];
    },
  });

const editorAttributes = ({
  props,
  invalid,
  errorId,
  contentClass,
}: Surface) => ({
  role: "textbox",
  "aria-label": props.label,
  "aria-multiline": "true",
  "aria-disabled": String(!!props.disabled),
  "aria-invalid": String(invalid),
  "aria-describedby": invalid ? errorId : "",
  class: contentClass,
});

export const richTextEngineOptions = (
  initial: Surface,
  readSurface: () => Surface,
  send: Send,
  extensions?: Extensions | RichTextEditorExtensions,
  actions: readonly CustomEditorAction[] = [],
): Pick<
  EditorOptions,
  | "content"
  | "editable"
  | "editorProps"
  | "extensions"
  | "onUpdate"
  | "onTransaction"
> => {
  const variables = () => variablesFor(readSurface().props);
  const defaults = [
    ...richTextExtensions({
      variables,
      taskLabel: () => readSurface().taskLabel,
    }),
    MarkdownClipboardExtension,
  ];
  return {
    content: decodeDocument(initial.props.value),
    editable: !initial.props.disabled,
    editorProps: { attributes: editorAttributes(initial) },
    extensions: [
      ...(Array.isArray(extensions)
        ? extensions
        : (extensions?.(defaults, variables) ?? defaults)),
      richTextFormattingExtension(readSurface, send),
      ValidationExtension.configure({
        maxLength: () => readSurface().props.maxLength,
        onInvalid: (invalid) =>
          send(RichTextEditorMessage.Invalid({ invalid })),
      }),
    ],
    onUpdate: ({ editor }) =>
      send(RichTextEditorMessage.Changed({ value: editor.getJSON() })),
    onTransaction: ({ editor, transaction }) => {
      if (transaction.getMeta(replacementMeta) === true)
        send(RichTextEditorMessage.Replaced());
      sendRichTextEditorStatus(editor, send, actions);
    },
  };
};

export const syncRichTextEditor = (
  editor: Editor,
  previous: Surface | undefined,
  next: Surface,
  actions: readonly CustomEditorAction[] = [],
) => {
  if (previous?.props.value !== next.props.value)
    replaceRichText(editor, next.props.value);
  if (previous && previous.props.disabled !== next.props.disabled)
    editor.setEditable(!next.props.disabled, false);
  if (
    previous?.props.label !== next.props.label ||
    previous.props.disabled !== next.props.disabled ||
    previous.props.compact !== next.props.compact ||
    previous.invalid !== next.invalid ||
    previous.errorId !== next.errorId ||
    previous.contentClass !== next.contentClass
  )
    editor.setOptions({ editorProps: { attributes: editorAttributes(next) } });
  if (previous?.linkOpen !== next.linkOpen)
    editor.view.updateState(editor.state);
  if (previous?.props.variables !== next.props.variables)
    refreshMentionLabels(editor, variablesFor(next.props));
  if (
    previous &&
    next.request &&
    next.request.serial !== previous.request?.serial
  ) {
    const { action } = next.request;
    if (action._tag === "Custom") {
      const item = actions.find((item) => item.id === action.id);
      if (item && editor.isEditable && editor.can().command(item.command))
        editor.commands.command(item.command);
    } else runEditorAction(editor, action, variablesFor(next.props));
  }
};

export const mountRichTextEditor = (
  node: HTMLDivElement,
  initial: Surface,
  changes: Stream.Stream<Surface>,
  extensions?: Extensions | RichTextEditorExtensions,
  actions: readonly CustomEditorAction[] = [],
) =>
  Stream.callback<Message>((queue) =>
    Effect.gen(function* () {
      let current = initial;
      const send: Send = (message) => {
        Queue.offerUnsafe(queue, message);
      };
      const editor = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            new Editor({
              element: node,
              ...richTextEngineOptions(
                initial,
                () => current,
                send,
                extensions,
                actions,
              ),
            }),
        ),
        (editor) => Effect.sync(() => editor.destroy()),
      );
      sendRichTextEditorStatus(editor, send, actions);
      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => {
          const previous = current;
          current = next;
          syncRichTextEditor(editor, previous, next, actions);
        }),
      );
    }),
  );
