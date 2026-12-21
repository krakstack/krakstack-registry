import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Story, TestHost } from "effect/ui/testing";
import { MarkdownInput } from "./html";
import {
  MarkdownInputEvents as Events,
  MarkdownInputMessage as Message,
} from "./index";

it.effect("replays editor events without emitting unchanged Markdown", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(MarkdownInput, {
      value: "- First",
      label: "Document",
      locale: "en",
    });
    const input = HtmlLocator.role("textbox", { name: "Document" });
    play.root.send(Message.Loaded({ supported: true }));
    play.root.send(
      Message.ToolsChanged({
        tools: { kind: "selection", x: 4, y: 5, items: [] },
      }),
    );
    yield* play.expect(input).toExist();
    expect(play.root.model()?.tools?.kind).toBe("selection");

    play.root.send(Message.CompositionStarted());
    play.root.send(Message.Format({ format: "bold" }));
    play.root.send(
      Message.SurfaceEdited({
        edit: { _tag: "Input", inputType: "insertCompositionText" },
        value: "Draft composition",
      }),
    );
    play.root.send(Message.CompositionEnded());
    play.root.send(
      Message.SurfaceEdited({
        edit: { _tag: "ListReturned", result: "exited" },
      }),
    );
    yield* play.expect(input).toExist();
    expect(play.root.emitted).toEqual([]);

    play.root.send(
      Message.SurfaceEdited({
        edit: { _tag: "HardBreakInserted" },
        value: "- First\\\n  Second",
      }),
    );
    yield* play.expect(input).toExist();
    expect(play.root.emitted).toEqual([
      Events.Changed({ value: "- First\\\n  Second" }),
    ]);
    expect(play.root.model()).toMatchObject({
      composing: false,
      tools: null,
      request: null,
    });
    const replay = Story.fromLog(MarkdownInput, play.root.log());
    expect(replay.divergence).toBeUndefined();
    expect(replay.model).toEqual(play.root.model());
  }).pipe(Effect.provide(TestHost.layer())),
);
