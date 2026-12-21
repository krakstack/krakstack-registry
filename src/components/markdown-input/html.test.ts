import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Story, TestHost } from "effect/ui/testing";
import { MarkdownInput } from "./html";
import { MarkdownInputMessage as Message } from "./index";
import { MarkdownSurfaceAction as Action } from "./schema";

const props = { value: "Reference", label: "Document", locale: "en" };
const button = (name: string) => HtmlLocator.role("button", { name });

it.effect(
  "reflects heading, history, and list availability in the toolbar",
  () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MarkdownInput, props);
      play.root.send(Message.Loaded({ supported: true }));
      yield* play.expect(button("Undo")).toBeDisabled();
      yield* play.expect(button("Redo")).toBeDisabled();
      play.root.send(
        Message.MarksChanged({
          marks: [],
          heading: "heading2",
          listDepth: { indentList: false, outdentList: true },
          textBlockBlocked: false,
        }),
      );
      play.root.send(
        Message.HistoryChanged({ history: { undo: true, redo: false } }),
      );
      yield* play
        .expect(button("Heading 1"))
        .toHaveAttribute("aria-pressed", "false");
      yield* play
        .expect(button("Heading 2"))
        .toHaveAttribute("aria-pressed", "true");
      yield* play
        .expect(button("Heading 3"))
        .toHaveAttribute("aria-pressed", "false");
      yield* play.expect(button("Undo")).toBeDisabled(false);
      yield* play.expect(button("Redo")).toBeDisabled();
      yield* play.expect(button("Indent list item")).toBeDisabled();
      yield* play.expect(button("Outdent list item")).toBeDisabled(false);
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "routes selection toolbar clicks through the mounted toggle group",
  () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(MarkdownInput, {
        ...props,
        features: { toolbar: false },
      });
      const selection = HtmlLocator.role("group", {
        name: "Selection formatting",
      });
      const strike = button("Strikethrough");
      play.root.send(Message.Loaded({ supported: true }));
      yield* play.expect(selection).toHaveCount(0);
      play.root.send(
        Message.ToolsChanged({
          tools: { kind: "selection", x: 4, y: 5, items: [] },
        }),
      );
      yield* play.expect(strike).toHaveAttribute("aria-pressed", "false");
      yield* play.click(strike);
      expect(play.root.model()?.request).toEqual({
        serial: 1,
        action: Action.Format({ format: "strike" }),
      });
      play.root.send(
        Message.MarksChanged({
          marks: ["strike"],
          heading: null,
          listDepth: { indentList: false, outdentList: false },
          textBlockBlocked: false,
        }),
      );
      yield* play.expect(strike).toHaveAttribute("aria-pressed", "true");
      yield* play.click(strike);
      expect(play.root.model()?.request?.serial).toBe(2);
      expect(
        Story.fromLog(MarkdownInput, play.root.log()).divergence,
      ).toBeUndefined();
    }).pipe(Effect.provide(TestHost.layer())),
);
