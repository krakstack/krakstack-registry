import { Mount, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Menu, Popover, ToggleGroup } from "effect/ui/kit";
import { Button, buttonVariants } from "@/components/effectcn/button";
import { Input, inputVariants } from "@/components/effectcn/input";
import {
  MenuItem,
  MenuPopup,
  MenuPositioner,
  MenuTrigger,
} from "@/components/effectcn/menu";
import { PopoverPopup, PopoverPositioner } from "@/components/effectcn/popover";
import {
  ToggleGroupItem,
  ToggleGroupRoot,
} from "@/components/effectcn/toggle-group";
import { krakstackLocaleRead } from "@/components/krakstack-provider/html";
import {
  Bold,
  Braces as VariableIcon,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  ListTodo,
  Minus,
  Pilcrow,
  Redo2,
  SquareCode,
  Strikethrough,
  TextQuote,
  Underline,
  Undo2,
  Unlink,
} from "@/lib/lucide-effect";
import { cn } from "@/lib/cn";
import { resolveRichTextEditorClasses, richTextHtmlBody } from "../classes";
import {
  EditorAction,
  type CustomEditorAction,
  type RichTextEditorEvents,
  RichTextEditorMessage as Message,
  RichTextEditorSurface,
  type RichTextEditorExtensions,
  mountRichTextEditor,
  richTextEditorBehaviours,
  richTextEditorMessages,
  richTextEditorOptions,
  richTextFormat,
  richTextLinkKey,
  richTextMarkToggled,
  richTextToolbar,
} from "../index";
import type { RichTextEditorSharedProps } from "../schema";

export type {
  RichTextEditorSharedProps as RichTextEditorProps,
  RichTextEditorMessages,
} from "../schema";
export { RichTextEditorPropsSchema } from "../schema";
export { RichTextEditorEvents } from "../index";

const icons = {
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strike: Strikethrough,
  code: Code,
  undo: Undo2,
  redo: Redo2,
  paragraph: Pilcrow,
  heading1: Heading1,
  heading2: Heading2,
  heading3: Heading3,
  bullet: List,
  numbered: ListOrdered,
  taskList: ListTodo,
  quote: TextQuote,
  codeBlock: SquareCode,
  divider: Minus,
  indentList: ListIndentIncrease,
  outdentList: ListIndentDecrease,
};

type ToolbarButtonOptions = {
  pressed?: boolean | undefined;
  blocked?: boolean;
  divided?: boolean;
};

export type ToolbarAction = CustomEditorAction & {
  label: string;
  icon: typeof Bold;
};
const defaultToolbar = [
  "history",
  "marks",
  "variable",
  "link",
  "blocks",
  "listDepth",
] as const;
export type ToolbarItem =
  (typeof defaultToolbar)[number] | keyof typeof icons | ToolbarAction;
export type EditorConfiguration = {
  extensions?: RichTextEditorExtensions;
  toolbar?: (defaults: readonly ToolbarItem[]) => readonly ToolbarItem[];
};

const buildEditor = (
  extensions?: RichTextEditorExtensions,
  items: readonly ToolbarItem[] = defaultToolbar,
) => {
  const actions = items.filter((item) => typeof item !== "string");
  const Attach = Mount.makeStream(
    "RichTextEditor.editor",
    { args: RichTextEditorSurface.fields },
    (node: HTMLDivElement, initial, changes) =>
      mountRichTextEditor(node, initial, changes, extensions, actions),
  );

  return Html.component({
    ...richTextEditorOptions,
    reads: { localeConfig: krakstackLocaleRead },
  }).make({
    ...richTextEditorBehaviours,
    view: (h, model) => {
      const richTextEditorClasses = resolveRichTextEditorClasses(
        h.props.classes,
      );
      const props = h.props;
      const copy = richTextEditorMessages(
        props.locale ?? h.reads.localeConfig?.locale ?? "en",
        props.messages,
      );
      const { status } = model;
      const disabled = !!props.disabled || !status.ready;
      const errorId = h.id("error");
      const linkId = h.id("link");
      const linkErrorId = h.id("link-error");
      const variableItems = (props.variables ?? []).map(({ key, label }) => ({
        value: key,
        label,
      }));
      const iconButton = (
        key: keyof typeof icons,
        message: typeof Message.Type,
        {
          pressed,
          blocked = false,
          divided = false,
        }: ToolbarButtonOptions = {},
      ) =>
        Button(h, {
          element: h.button.on("mousedown", () => undefined, {
            preventDefault: "always",
          }),
          size: "icon-sm",
          variant: "ghost",
          class: cn(
            "aria-pressed:bg-brand-soft aria-pressed:text-brand-soft-foreground",
            divided && richTextEditorClasses.toolbarDivider,
          ),
          props: { type: "button", disabled: disabled || blocked },
          onPress: message,
        })
          .attrs({
            title: copy[key],
            "aria-label": copy[key],
            "aria-pressed":
              pressed === undefined ? undefined : pressed ? "true" : "false",
          })
          .children(icons[key](h, { size: 16 }));
      const tools = richTextToolbar(status);
      const hasVariables = variableItems.length > 0;
      const variableMenu =
        hasVariables &&
        Menu(h, {
          props: {
            open: !disabled && model.variableOpen,
            disabled,
            align: "start",
            items: variableItems,
          },
          onEmit: {
            RequestedOpen: () => Message.SetVariableOpen({ open: true }),
            RequestedClose: () => Message.SetVariableOpen({ open: false }),
            Picked: ({ value }) =>
              Message.Action({ action: EditorAction.Insert({ key: value }) }),
            Highlighted: () => undefined,
            RequestedQuery: () => undefined,
            Settled: () => undefined,
          },
          view: (menu) =>
            h.div.class("contents").children(
              MenuTrigger(h, menu, {
                variant: "ghost",
                size: "icon-sm",
                class:
                  tools.marks.length === 0
                    ? richTextEditorClasses.toolbarDivider
                    : undefined,
              })
                .attrs({ "aria-label": copy.variable, title: copy.variable })
                .children(VariableIcon(h, { size: 16 })),
              MenuPositioner(h, menu).children(
                MenuPopup(h, menu, {
                  class: richTextEditorClasses.variableMenu,
                }).children(
                  ...variableItems.map(({ value, label }) =>
                    MenuItem(h, menu, { value })
                      .attr("aria-label", label)
                      .children(
                        h.span.class("truncate").children(label),
                        h.code
                          .class(richTextEditorClasses.variableToken)
                          .children(`{{${value}}}`),
                      ),
                  ),
                ),
              ),
            ),
        });
      const linkEditor =
        tools.link &&
        Popover(h, {
          props: {
            open: !disabled && model.linkOpen,
            align: "start",
            sideOffset: 4,
          },
          onEmit: {
            RequestedOpen: () => Message.OpenLink(),
            RequestedClose: () => Message.CloseLink(),
            Settled: () => undefined,
          },
          view: (popover) =>
            h.div.class("contents").children(
              popover
                .trigger({
                  disabled,
                  element: h.button
                    .class(
                      buttonVariants({
                        size: "icon-sm",
                        variant: "ghost",
                        class: cn(
                          "aria-pressed:bg-brand-soft aria-pressed:text-brand-soft-foreground",
                          tools.marks.length === 0 &&
                            !hasVariables &&
                            richTextEditorClasses.toolbarDivider,
                        ),
                      }),
                    )
                    .on("mousedown", () => undefined, {
                      preventDefault: "always",
                    }),
                })
                .attrs({
                  "aria-label": copy.link,
                  "aria-pressed": status.href !== null ? "true" : "false",
                  title: copy.link,
                })
                .children(Link2(h, { size: 16 })),
              popover.portal(h.div)?.children(
                PopoverPositioner(h, popover).children(
                  PopoverPopup(h, popover, {
                    class: richTextEditorClasses.linkForm,
                  })
                    .attr("aria-label", copy.link)
                    .children(
                      h.div.class(richTextEditorClasses.linkField).children(
                        h.label.attr("for", linkId).children(copy.linkUrl),
                        Input(h, {
                          props: { value: model.link, disabled },
                          onUpdate: ({ value }) =>
                            Message.EditLink({ link: value }),
                        })
                          .attrs({
                            id: linkId,
                            "aria-describedby": model.linkError
                              ? linkErrorId
                              : undefined,
                            "aria-invalid": model.linkError ? "true" : "false",
                            placeholder: "https://",
                          })
                          .on("keydown", ({ key }) => richTextLinkKey(key), {
                            preventDefault: true,
                          }),
                        model.linkError &&
                          h.span
                            .attrs({ id: linkErrorId, role: "alert" })
                            .class(richTextEditorClasses.linkError)
                            .children(copy.invalidLink),
                      ),
                      h.div.class(richTextEditorClasses.linkActions).children(
                        status.href !== null &&
                          Button(h, {
                            props: { type: "button", disabled },
                            size: "sm",
                            variant: "ghost",
                            class: richTextEditorClasses.unlinkButton,
                            onPress: richTextFormat("unlink"),
                          }).children(Unlink(h, { size: 16 }), copy.unlink),
                        Button(h, {
                          props: { type: "button" },
                          size: "sm",
                          variant: "ghost",
                          onPress: Message.CloseLink(),
                        }).children(copy.cancel),
                        Button(h, {
                          props: { type: "button", disabled },
                          size: "sm",
                          onPress: Message.ApplyLink(),
                        }).children(copy.apply),
                      ),
                    ),
                ),
              ),
            ),
        });
      const anchor =
        props.compact && !disabled && !model.menuDismissed
          ? model.menuAnchor?.rect
          : undefined;
      const toolbarItem = (item: ToolbarItem) => {
        if (typeof item !== "string") {
          return Button(h, {
            element: h.button.on("mousedown", () => undefined, {
              preventDefault: "always",
            }),
            variant: "ghost",
            size: "icon-sm",
            props: {
              type: "button",
              disabled: disabled || !!status.disabledActions?.includes(item.id),
            },
            onPress: Message.Action({
              action: EditorAction.Custom({ id: item.id }),
            }),
          })
            .key(item.id)
            .attrs({ "aria-label": item.label, title: item.label })
            .children(item.icon(h, { size: 16 }));
        }
        switch (item) {
          case "variable":
            return variableMenu;
          case "link":
            return linkEditor;
          case "history":
            return h.div.class(richTextEditorClasses.toolbarGroup).children(
              iconButton("undo", richTextFormat("undo"), {
                blocked: !status.undo,
              }),
              iconButton("redo", richTextFormat("redo"), {
                blocked: !status.redo,
              }),
            );
          case "marks":
            return (
              tools.marks.length > 0 &&
              ToggleGroup(h, {
                props: {
                  multiple: true,
                  disabled,
                  value: status.marks,
                  items: tools.marks.map((value) => ({ value })),
                },
                onEmit: ({ value }) => richTextMarkToggled(status, value),
                view: (parts) =>
                  ToggleGroupRoot(h, parts, {
                    size: "sm",
                    class: "contents",
                  }).children(
                    ...tools.marks.map((mark, index) =>
                      ToggleGroupItem(h, parts, {
                        value: mark,
                        class: cn(
                          "group-data-[size=sm]/toggle-group:px-0",
                          index === 0 && richTextEditorClasses.toolbarDivider,
                        ),
                      })
                        .attrs({
                          title: copy[mark],
                          "aria-label": copy[mark],
                        })
                        .on("pointerdown", () => undefined, {
                          preventDefault: "always",
                        })
                        .children(icons[mark](h, { size: 16 })),
                    ),
                  ),
              })
            );
          case "blocks":
            return tools.blocks.map((kind, index) =>
              iconButton(kind, richTextFormat(kind), {
                pressed:
                  kind === "divider" ? undefined : status.blocks.includes(kind),
                divided: index === 0,
              }),
            );
          case "listDepth":
            return tools.listDepth.map((kind, index) =>
              iconButton(kind, richTextFormat(kind), {
                blocked: !status[kind],
                divided: index === 0,
              }),
            );
          case "undo":
          case "redo":
          case "indentList":
          case "outdentList":
            return iconButton(item, richTextFormat(item), {
              blocked: !status[item],
            });
          default:
            return (
              status.available.includes(item) &&
              iconButton(item, richTextFormat(item), {
                pressed:
                  item === "divider"
                    ? undefined
                    : [...status.marks, ...status.blocks].includes(item),
              })
            );
        }
      };
      const toolbar =
        items.length > 0 &&
        h.div
          .attrs({ role: "group", "aria-label": copy.toolbar })
          .class(
            cn(
              richTextEditorClasses.toolbar,
              props.compact && "border-b-0 bg-transparent p-1",
            ),
          )
          .children(...items.map(toolbarItem));
      return h.div
        .class(
          inputVariants({
            class: cn(
              "h-auto p-0",
              model.invalid
                ? "border-destructive has-[.tiptap:focus-visible]:ring-destructive/20"
                : "has-[.tiptap:focus-visible]:border-ring has-[.tiptap:focus-visible]:ring-ring/20",
              richTextEditorClasses.root,
              props.className,
            ),
          }),
        )
        .attrs({
          "data-slot": "rich-text-editor",
          "data-compact": props.compact ? "" : undefined,
        })
        .children(
          !props.compact && toolbar,
          toolbar &&
            anchor &&
            Popover(h, {
              props: {
                open: true,
                anchor,
                side: "top",
                align: "start",
                sideOffset: 6,
                positionMethod: "fixed",
                initialFocus: false,
                finalFocus: false,
              },
              onEmit: {
                RequestedOpen: () => undefined,
                // Applying a link moves focus from the popup back to the selection.
                RequestedClose: ({ reason }) =>
                  reason === "focus-out" ? undefined : Message.DismissMenu(),
                Settled: () => undefined,
              },
              view: (popover) =>
                h.div.class("contents").children(
                  popover.portal(h.div)?.children(
                    PopoverPositioner(h, popover).children(
                      PopoverPopup(h, popover, {
                        size: "auto",
                        class: cn(
                          "gap-0 p-0",
                          richTextEditorClasses.floatingMenu,
                        ),
                      })
                        .attr("aria-label", copy.toolbar)
                        .children(toolbar),
                    ),
                  ),
                ),
            }),
          h.div.key("editor").onMount(
            Attach({
              props,
              request: model.request,
              invalid: model.invalid,
              errorId,
              taskLabel: copy.task,
              menuOpen: !!anchor,
              linkOpen:
                !disabled && model.linkOpen && (!props.compact || !!anchor),
              contentClass: cn(richTextHtmlBody, richTextEditorClasses.surface),
            }).pipe(Mount.map((message) => message)),
          ),
          model.invalid &&
            h.p
              .attrs({ id: errorId, role: "alert" })
              .class(cn("text-xs", richTextEditorClasses.editorError))
              .children(copy.invalid),
        );
    },
  });
};

const base = buildEditor();
const keepExtensions: RichTextEditorExtensions = (defaults) => defaults;
const keepToolbar = (defaults: readonly ToolbarItem[]) => defaults;
const editors = new WeakMap<
  NonNullable<EditorConfiguration["extensions"]>,
  WeakMap<NonNullable<EditorConfiguration["toolbar"]>, typeof base>
>();

// Component identity owns the live Tiptap instance. Reuse it across parent renders.
const configured = ({
  extensions = keepExtensions,
  toolbar = keepToolbar,
}: EditorConfiguration) => {
  if (extensions === keepExtensions && toolbar === keepToolbar) return base;
  let variants = editors.get(extensions);
  if (!variants) {
    variants = new WeakMap();
    editors.set(extensions, variants);
  }
  const cached = variants.get(toolbar);
  if (cached) return cached;
  const editor = buildEditor(extensions, toolbar(defaultToolbar));
  variants.set(toolbar, editor);
  return editor;
};

export const RichTextEditor = Object.assign(
  <Msg>(
    h: View.HelperBase<Msg, unknown>,
    options: EditorConfiguration &
      View.Child.Options<
        RichTextEditorSharedProps,
        typeof RichTextEditorEvents.Type,
        NoInfer<Msg>
      >,
  ) => configured(options)(h, options),
  base,
);
