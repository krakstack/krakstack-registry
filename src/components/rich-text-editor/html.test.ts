// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, within, waitFor } from "@testing-library/dom";
import { Effect, Schema } from "effect";
import { BrowserHost, Html } from "effect/ui/html";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Bold } from "@/lib/lucide-effect";
import { afterEach, beforeEach, vi } from "vitest";
import { richTextFromString } from "@/lib/rich-text/model";
import { RichTextEditor, type EditorConfiguration } from "./html";
import type { RichTextEditorSharedProps } from "./schema";

beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    value: () => undefined,
    configurable: true,
  });
  Object.defineProperty(Range.prototype, "getClientRects", {
    value: () => [],
    configurable: true,
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    value: () => new DOMRect(),
    configurable: true,
  });
});

afterEach(async () => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
});

describe("Effect UI Tiptap editor", () => {
  it.live(
    "composes extensions and runs a native command only on dispatch",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));
        yield* Effect.addFinalizer(() => Effect.sync(() => host.remove()));
        const captured: string[] = [];
        const extra = Extension.create({ name: "capture" });
        const config: EditorConfiguration = {
          extensions: (defaults) => [...defaults, extra],
          toolbar: (defaults) => [
            ...defaults,
            {
              id: "capture",
              label: "Capture",
              icon: Bold,
              command: ({ editor, state, dispatch }) => {
                if (!editor.extensionManager.extensions.includes(extra))
                  return false;
                if (dispatch) captured.push(state.doc.textContent);
                return true;
              },
            },
          ],
        };
        const replacement: EditorConfiguration = {
          extensions: () => [StarterKit],
          toolbar: () => ["bold"],
        };
        const Example = Html.component({
          name: "EditorExample",
          model: Schema.Null,
          message: Schema.Never,
        }).make({
          init: () => null,
          update: () => null,
          view: (h) =>
            h.div.children(
              ...[config, replacement].map((options, i) =>
                RichTextEditor(h, {
                  ...options,
                  key: String(i),
                  props: {
                    label: `Body ${i}`,
                    value: richTextFromString("Hello"),
                  },
                }),
              ),
            ),
        });
        yield* BrowserHost.mountEffect(Example, {}, host);
        yield* Effect.promise(async () => {
          const view = within(host);
          const button = await view.findByRole("button", { name: "Capture" });
          await waitFor(() =>
            expect(button.hasAttribute("disabled")).toBe(false),
          );
          expect(captured).toEqual([]);
          expect(view.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
          expect(view.getAllByRole("button", { name: "Bold" })).toHaveLength(2);
          fireEvent.click(button);
          await waitFor(() => expect(captured).toEqual(["Hello"]));
        });
      }),
  );

  it.live("uses toolbar choices to format text and insert a variable", () =>
    Effect.gen(function* () {
      const host = document.body.appendChild(document.createElement("div"));

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          host.remove();
        }),
      );

      const props = {
        label: "Message",
        value: richTextFromString("Hello"),
        variables: [
          {
            key: "name",
            label: "Name",
            type: "text" as const,
            sample: "Ada",
          },
        ],
      };
      const changes: (typeof props.value)[] = [];
      const root = yield* BrowserHost.mountEffect(RichTextEditor, props, host, {
        onEmit: ({ value }) => {
          changes.push(value);
        },
      });
      yield* Effect.promise(async () => {
        const view = within(host);
        await view.findByRole("textbox", { name: "Message" });
        const heading = view.getByRole("button", { name: "Heading 2" });
        await waitFor(() =>
          expect(heading.hasAttribute("disabled")).toBe(false),
        );
        fireEvent.click(heading);
        await waitFor(() =>
          expect(changes[0]?.content?.[0]?.type).toBe("heading"),
        );
        root.setProps({ ...props, value: changes[0]! });
        fireEvent.click(view.getByRole("button", { name: "Insert variable" }));
        const variable = await view.findByRole("menuitem", { name: "Name" });
        fireEvent.click(variable);
        await waitFor(() =>
          expect(changes[1]?.content?.[0]?.content).toContainEqual(
            expect.objectContaining({ type: "mention" }),
          ),
        );
      });
    }),
  );

  it.live(
    "edits the controlled document, preserves echo history and unmounts the editor",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            expect(host.childNodes.length).toBe(0);
            host.remove();
          }),
        );

        const props: RichTextEditorSharedProps = {
          label: "Message",
          value: richTextFromString("Hello"),
        };
        const changes: (typeof props.value)[] = [];
        const root = yield* BrowserHost.mountEffect(
          RichTextEditor,
          props,
          host,
          {
            onEmit: ({ value }) => {
              changes.push(value);
            },
          },
        );
        yield* Effect.promise(async () => {
          const view = within(host);
          const editor = await view.findByRole("textbox", {
            name: "Message",
          });
          fireEvent.paste(editor, {
            clipboardData: {
              getData: (type: string) =>
                type === "text/plain" ? "World " : "",
            },
          });
          await waitFor(() => expect(changes).toHaveLength(1));
          expect(changes[0]).toMatchObject({ type: "doc" });
          root.setProps({ ...props, value: changes[0]! });
          await waitFor(() =>
            expect(
              view
                .getByRole("button", { name: "Undo" })
                .hasAttribute("disabled"),
            ).toBe(false),
          );
          fireEvent.click(view.getByRole("button", { name: "Undo" }));
          await waitFor(() => expect(editor.textContent).toBe("Hello"));
          root.setProps({
            ...props,
            value: richTextFromString("Replacement"),
            disabled: true,
          });
          await waitFor(() => expect(editor.textContent).toBe("Replacement"));
          expect(editor.getAttribute("contenteditable")).toBe("false");
        });
      }),
  );
});
