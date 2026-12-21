import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import {
  MarkdownInputEvents as Events,
  MarkdownInputMessage as Message,
  MarkdownInputModel,
  markdownInputMessages,
  markdownMenuItems,
} from "./index";
import { MarkdownSurfaceAction as Action } from "./schema";

const props = { value: "- First", label: "Document", locale: "en" };
const variable = { key: "first_name", label: "First name" };

it.effect(
  "rejects invalid links and trims a corrected URL before applying it",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MarkdownInputModel, props);
      story
        .send(Message.Loaded({ supported: true }))
        .send(
          Message.LinkOpened({
            id: 1,
            position: { x: 0, y: 0, above: false },
            focus: false,
            href: null,
          }),
        )
        .send(Message.LinkEdited({ value: "not a URL" }))
        .send(Message.LinkApplied({}));
      expect(story.model.link?.invalid).toBe(true);
      expect(story.model.request).toBeNull();

      story.send(Message.LinkEdited({ value: " https://example.com " }));
      expect(story.model.link?.invalid).toBe(false);
      story.send(Message.LinkApplied({}));
      expect(story.model.request?.action).toEqual(
        Action.SetLink({ href: "https://example.com" }),
      );
    }),
);

it.effect("only emits the committed Markdown during composition", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MarkdownInputModel, props);
    story
      .send(Message.Loaded({ supported: true }))
      .send(Message.CompositionStarted())
      .send(Message.Format({ format: "bold" }))
      .send(
        Message.Input({
          inputType: "insertCompositionText",
          value: "Draft composition",
        }),
      );
    expect(story.model.request).toBeNull();

    story
      .send(Message.CompositionEnded())
      .send(Message.ListReturned({ result: "exited" }))
      .send(Message.CompositionCommitted({ value: "- First\n- Second" }))
      .emitted(Events.Changed({ value: "- First\n- Second" }));
  }),
);

it.effect(
  "drops the old history and list actions when replacing a document",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MarkdownInputModel, props);
      story
        .send(Message.Loaded({ supported: true }))
        .send(Message.Format({ format: "undo" }));
      expect(story.model.request).toBeNull();

      story
        .send(Message.HistoryChanged({ history: { undo: true, redo: false } }))
        .send(Message.Format({ format: "undo" }));
      const undo = { serial: 1, action: Action.Format({ format: "undo" }) };
      expect(story.model.request).toEqual(undo);

      story
        .send(
          Message.MarksChanged({
            marks: [],
            heading: null,
            listDepth: { indentList: true, outdentList: false },
            textBlockBlocked: true,
          }),
        )
        .send(Message.Format({ format: "heading3" }));
      expect(story.model.request).toEqual(undo);

      story
        .send(Message.SurfaceReplaced({ restoreFocus: true }))
        .send(Message.Format({ format: "undo" }))
        .send(Message.Format({ format: "indentList" }));
      expect(story.model.request).toEqual(undo);
      expect(story.model).toMatchObject({
        surfaceVersion: 1,
        restoreFocus: true,
      });
      story.send(Message.Format({ format: "heading3" }));
      expect(story.model.request).toEqual({
        serial: 2,
        action: Action.Format({ format: "heading3" }),
      });
    }),
);

it.effect(
  "wraps menu navigation and resets the active item after filtering",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MarkdownInputModel, {
        ...props,
        variables: [variable],
      });
      const items = markdownMenuItems(markdownInputMessages("en", undefined), [
        variable,
      ]);
      const tools = { kind: "slash" as const, x: 0, y: 0, items };
      story
        .send(Message.Loaded({ supported: true }))
        .send(Message.ToolsChanged({ tools }))
        .send(Message.MenuMoved({ direction: -1 }))
        .send(Message.MenuPicked({}));
      expect(story.model.request?.action).toEqual(
        Action.InsertVariable({ key: variable.key, fromSlash: true }),
      );

      story.send(
        Message.ToolsChanged({
          tools: {
            ...tools,
            items: items.filter(
              (item) => item._tag === "Block" && item.format === "quote",
            ),
          },
        }),
      );
      expect(story.model.active).toBe(0);
      story.send(Message.MenuPicked({}));
      expect(story.model.request?.action).toEqual(
        Action.InsertBlock({ format: "quote" }),
      );
    }),
);

it.effect("only requests a configured code language for a known block", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MarkdownInputModel, {
      ...props,
      codeLanguages: ["ts"],
    });
    story
      .send(Message.Loaded({ supported: true }))
      .send(
        Message.CodeBlocksChanged({
          blocks: [{ id: 1, language: "", left: 0, right: 0, top: 0 }],
        }),
      )
      .send(Message.CodeLanguageSelected({ id: 2, language: "ts" }))
      .send(Message.CodeLanguageSelected({ id: 1, language: "python" }))
      .send(Message.CodeLanguageSelected({ id: 1, language: "" }));
    expect(story.model.request).toBeNull();

    story.send(Message.CodeLanguageSelected({ id: 1, language: "ts" }));
    expect(story.model.request?.action).toEqual(
      Action.SetCodeLanguage({ id: 1, language: "ts" }),
    );
  }),
);
