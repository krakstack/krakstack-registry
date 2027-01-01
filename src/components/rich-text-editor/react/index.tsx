import { Schema } from "effect";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import {
  Fragment,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  ListTodo,
  Minus,
  Pilcrow,
  SquareCode,
  Strikethrough,
  TextQuote,
  Underline,
  Undo2,
  Redo2,
  Link2,
  Unlink,
  Braces,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useKrakstackLocale } from "@/components/ui/krakstack-provider";
import { RichTextDocument, RichTextVariable } from "@/lib/rich-text/schema";
import { richTextExtensions } from "@/lib/rich-text/tiptap";
import { ModelMessageLogContext, React } from "@/lib/effect-ui-adapter/react";
import { cn } from "@/lib/utils";
import { resolveRichTextEditorClasses, richTextReactBody } from "../classes";
import {
  EditorAction,
  type EditorConfiguration as SharedConfiguration,
  type ToolbarItem as SharedToolbarItem,
  type ToolbarAction as SharedToolbarAction,
  type ToolbarButtonOptions,
  type ToolbarControl,
  resolveToolbar,
  toolbarControls,
  RichTextEditorMessage as Message,
  type RichTextEditorSurface,
  richTextEditorBehaviours,
  richTextEditorMessages,
  richTextEditorOptions,
  richTextEngineOptions,
  richTextFormat,
  richTextLinkKey,
  richTextMarkToggled,
  richTextToolbar,
  sendRichTextEditorStatus,
  syncRichTextEditor,
} from "../index";
import type { RichTextEditorSharedProps } from "../schema";

export type { RichTextEditorMessages } from "../schema";
export type RichTextEditorProps = RichTextEditorSharedProps &
  EditorConfiguration & {
    onChange: (value: JSONContent) => void;
    contentStyle?: CSSProperties;
    onReady?: (editor: Editor) => void;
  };

const icons = {
  undo: Undo2,
  redo: Redo2,
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strike: Strikethrough,
  code: Code,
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

export type ToolbarAction = SharedToolbarAction<typeof Bold>;
export type ToolbarItem = SharedToolbarItem<typeof Bold>;
export type EditorConfiguration = SharedConfiguration<typeof Bold>;

const RichTextEditorModel = React.component(richTextEditorOptions).make(
  richTextEditorBehaviours,
);

/** Tiptap's static React renderer, not a KrakStack document renderer. */
export const RichTextContent = ({
  value,
  variables = [],
  values,
}: {
  value: JSONContent;
  variables?: readonly RichTextVariable[];
  values?: Readonly<Record<string, string>>;
}) =>
  renderToReactElement({
    extensions: richTextExtensions({ variables: () => variables }),
    content: Schema.decodeSync(RichTextDocument)(value),
    options: {
      nodeMapping: {
        mention: ({ node }) => {
          const key = Schema.decodeUnknownSync(RichTextVariable.fields.key)(
            node.attrs.id,
          );
          return (
            values?.[key] ??
            `{{${variables.find((variable) => variable.key === key)?.label ?? key}}}`
          );
        },
      },
    },
  });

export const RichTextEditor = ({
  onChange,
  contentStyle,
  extensions,
  toolbar: composeToolbar,
  onReady,
  ...props
}: RichTextEditorProps) => {
  const { className, compact, disabled, messages, variables } = props;
  const { items, actions } = useMemo(
    () => resolveToolbar(composeToolbar),
    [composeToolbar],
  );
  const richTextEditorClasses = resolveRichTextEditorClasses(props.classes);
  const locale = useKrakstackLocale(props.locale);
  const copy = richTextEditorMessages(locale, messages);
  const messageLog = useContext(ModelMessageLogContext);
  const {
    model: {
      status,
      invalid,
      linkOpen,
      link,
      linkError,
      request,
      variableOpen,
      menuAnchor,
      menuDismissed,
    },
    send,
  } = React.useView(RichTextEditorModel, props, {
    onEmit: ({ value }) => onChange(value),
  });
  const errorId = useId();
  const linkId = useId();
  const linkErrorId = `${linkId}-error`;
  const anchor =
    compact && !disabled && messageLog !== null && !menuDismissed
      ? menuAnchor?.rect
      : undefined;
  const surface: typeof RichTextEditorSurface.Type = {
    props,
    request,
    invalid,
    errorId,
    taskLabel: copy.task,
    menuOpen: !!anchor,
    linkOpen:
      !disabled && messageLog !== null && linkOpen && (!compact || !!anchor),
    contentClass: cn(
      richTextReactBody.padding,
      contentStyle?.fontSize === undefined && richTextReactBody.fontSize,
      contentStyle?.lineHeight === undefined && richTextReactBody.lineHeight,
      richTextEditorClasses.surface,
    ),
  };
  const readSurface = useEffectEvent(() => surface);
  const previous = useRef<{
    editor: Editor;
    surface: typeof RichTextEditorSurface.Type;
  } | null>(null);
  const editor = useEditor(
    {
      ...richTextEngineOptions(surface, readSurface, send, extensions, actions),
      immediatelyRender: false,
      onCreate: ({ editor }) => onReady?.(editor),
    },
    [extensions],
  );
  const focusEditor = () => {
    editor?.view.focus();
    return false;
  };
  useEffect(() => {
    if (editor && messageLog !== null)
      sendRichTextEditorStatus(editor, send, actions);
  }, [editor, messageLog, send, actions]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const last = previous.current;
    previous.current = { editor, surface };
    syncRichTextEditor(
      editor,
      last?.editor === editor ? last.surface : undefined,
      surface,
      actions,
    );
  });
  const toolDisabled = disabled || !editor || messageLog === null;
  const iconButton = (
    key: keyof typeof icons,
    onClick: () => void,
    { pressed, blocked = false, divided = false }: ToolbarButtonOptions = {},
  ) => {
    const Icon = icons[key];
    return (
      <Button
        key={key}
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn(
          "aria-pressed:bg-muted",
          divided && richTextEditorClasses.toolbarDivider,
        )}
        aria-label={copy[key]}
        title={copy[key]}
        aria-pressed={pressed}
        disabled={toolDisabled || blocked}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        <Icon aria-hidden="true" />
      </Button>
    );
  };
  const tools = richTextToolbar(status);
  const variableMenu =
    variables && variables.length > 0 ? (
      <DropdownMenu
        open={!toolDisabled && variableOpen}
        onOpenChange={(open) => send(Message.SetVariableOpen({ open }))}
      >
        <DropdownMenuTrigger
          disabled={toolDisabled}
          aria-label={copy.variable}
          title={copy.variable}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={
                tools.marks.length === 0
                  ? richTextEditorClasses.toolbarDivider
                  : undefined
              }
            />
          }
        >
          <Braces aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          finalFocus={focusEditor}
          className={richTextEditorClasses.variableMenu}
        >
          {variables.map(({ key, label }) => (
            <DropdownMenuItem
              key={key}
              aria-label={label}
              onClick={() =>
                send(Message.Action({ action: EditorAction.Insert({ key }) }))
              }
            >
              <span className="truncate">{label}</span>
              <code
                className={richTextEditorClasses.variableToken}
              >{`{{${key}}}`}</code>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;
  const linkEditor = tools.link && (
    <Popover
      open={!toolDisabled && linkOpen}
      onOpenChange={(open) =>
        send(open ? Message.OpenLink() : Message.CloseLink())
      }
    >
      <PopoverTrigger
        disabled={toolDisabled}
        aria-label={copy.link}
        aria-pressed={status.href !== null}
        title={copy.link}
        onPointerDown={(event) => event.preventDefault()}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn(
              "aria-pressed:bg-muted",
              tools.marks.length === 0 &&
                !variableMenu &&
                richTextEditorClasses.toolbarDivider,
            )}
          />
        }
      >
        <Link2 aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={copy.link}
        className={richTextEditorClasses.linkForm}
        finalFocus={() => editor?.view.dom ?? false}
      >
        <div className={richTextEditorClasses.linkField}>
          <label htmlFor={linkId}>{copy.linkUrl}</label>
          <Input
            id={linkId}
            value={link}
            disabled={disabled}
            aria-invalid={linkError}
            aria-describedby={linkError ? linkErrorId : undefined}
            placeholder="https://"
            onChange={(event) =>
              send(Message.EditLink({ link: event.target.value }))
            }
            onKeyDown={(event) => {
              const message = richTextLinkKey(event.key);
              if (!message) return;
              event.preventDefault();
              send(message);
            }}
          />
          {linkError && (
            <span
              id={linkErrorId}
              role="alert"
              className={richTextEditorClasses.linkError}
            >
              {copy.invalidLink}
            </span>
          )}
        </div>
        <div className={richTextEditorClasses.linkActions}>
          {status.href !== null && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              className={richTextEditorClasses.unlinkButton}
              onClick={() => send(richTextFormat("unlink"))}
            >
              <Unlink aria-hidden="true" data-icon="inline-start" />
              {copy.unlink}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => send(Message.CloseLink())}
          >
            {copy.cancel}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => send(Message.ApplyLink())}
          >
            {copy.apply}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
  const controls = toolbarControls(items, status, tools, !!variables?.length);
  const toolbarItem = (control: ToolbarControl<typeof Bold>) => {
    if (control.kind === "custom") {
      const item = control.action;
      const Icon = item.icon;
      return (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className={
            control.divided ? richTextEditorClasses.toolbarDivider : undefined
          }
          aria-label={item.label}
          title={item.label}
          disabled={toolDisabled || control.blocked}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() =>
            send(
              Message.Action({ action: EditorAction.Custom({ id: item.id }) }),
            )
          }
        >
          <Icon aria-hidden="true" />
        </Button>
      );
    }
    switch (control.kind) {
      case "variable":
        return variableMenu;
      case "link":
        return linkEditor;
      case "group":
        return (
          <div className={richTextEditorClasses.toolbarGroup}>
            {control.buttons.map(({ format, options }) =>
              iconButton(format, () => send(richTextFormat(format)), options),
            )}
          </div>
        );
      case "marks":
        return (
          tools.marks.length > 0 && (
            <ToggleGroup
              multiple
              size="sm"
              spacing={0.5}
              className="contents"
              disabled={toolDisabled}
              value={status.marks}
              onValueChange={(value) => {
                const message = richTextMarkToggled(status, value);
                if (message) send(message);
              }}
            >
              {tools.marks.map((mark, index) => {
                const Icon = icons[mark];
                return (
                  <ToggleGroupItem
                    key={mark}
                    type="button"
                    value={mark}
                    title={copy[mark]}
                    aria-label={copy[mark]}
                    className={cn(
                      "px-0",
                      index === 0 && richTextEditorClasses.toolbarDivider,
                    )}
                    onPointerDown={(event) => event.preventDefault()}
                  >
                    <Icon aria-hidden="true" />
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
          )
        );
    }
  };
  const toolbar = controls.length > 0 && (
    <div
      role="group"
      aria-label={copy.toolbar}
      className={cn(
        richTextEditorClasses.toolbar,
        compact && "border-b-0 bg-transparent p-1",
      )}
    >
      {controls.map((control) => {
        const key =
          control.kind === "custom"
            ? `custom:${control.action.id}`
            : control.kind === "group"
              ? control.key
              : control.kind;
        return <Fragment key={key}>{toolbarItem(control)}</Fragment>;
      })}
    </div>
  );
  return (
    <div
      data-slot="rich-text-editor"
      data-compact={compact ? "" : undefined}
      className={cn(
        "border-input text-foreground dark:bg-input/30 w-full min-w-0 rounded-md border bg-transparent shadow-xs transition-[color,box-shadow]",
        invalid
          ? "border-destructive has-[.tiptap:focus-visible]:ring-destructive/20 dark:border-destructive/50 dark:has-[.tiptap:focus-visible]:ring-destructive/40"
          : "has-[.tiptap:focus-visible]:border-ring has-[.tiptap:focus-visible]:ring-ring/50",
        richTextEditorClasses.root,
        className,
      )}
    >
      {!compact && toolbar}
      {toolbar && anchor && (
        <Popover
          open
          onOpenChange={(open) => {
            if (!open) send(Message.DismissMenu());
          }}
        >
          <BasePopover.Portal>
            <BasePopover.Positioner
              anchor={{
                getBoundingClientRect: () =>
                  new DOMRect(anchor.x, anchor.y, anchor.width, anchor.height),
              }}
              positionMethod="fixed"
              side="top"
              align="start"
              sideOffset={6}
              className="z-50"
            >
              <BasePopover.Popup
                aria-label={copy.toolbar}
                initialFocus={false}
                finalFocus={false}
                className={richTextEditorClasses.floatingMenu}
              >
                {toolbar}
              </BasePopover.Popup>
            </BasePopover.Positioner>
          </BasePopover.Portal>
        </Popover>
      )}
      <EditorContent editor={editor} style={contentStyle} />
      {invalid ? (
        <p
          id={errorId}
          role="alert"
          className={cn("text-sm", richTextEditorClasses.editorError)}
        >
          {copy.invalid}
        </p>
      ) : null}
    </div>
  );
};
