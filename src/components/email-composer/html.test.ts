// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { within, waitFor } from "@testing-library/dom";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { EmailComposer } from "./html.experimental";

describe("Effect UI Email Composer", () => {
  it.live(
    "exports variable samples to the sandboxed HTML and text previews",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            host.remove();
          }),
        );

        const props = {
          label: "Message",
          value: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Hello " },
                  { type: "mention", attrs: { id: "name" } },
                ],
              },
            ],
          },
          variables: [
            {
              key: "name",
              label: "Name",
              sample: "Alex",
              type: "text" as const,
            },
          ],
        };
        const root = yield* BrowserHost.mountEffect(EmailComposer, props, host);
        yield* Effect.promise(async () => {
          const view = within(host);
          const frame = await view.findByTitle("Email preview");
          await waitFor(() =>
            expect(frame.getAttribute("srcdoc")).toContain("Alex"),
          );
          expect(frame.getAttribute("sandbox")).toBe("");
          expect(
            (view.getByLabelText("Plain-text email") as HTMLTextAreaElement)
              .value,
          ).toContain("Hello Alex");
          root.setProps({
            ...props,
            variables: [{ ...props.variables[0]!, sample: "Sam" }],
          });
          await waitFor(() =>
            expect(frame.getAttribute("srcdoc")).toContain("Sam"),
          );
        });
      }),
  );
});
