// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, within, waitFor } from "@testing-library/dom";
import { Effect, Schema } from "effect";
import { BrowserHost, Html } from "effect/ui/html";
import { afterEach, beforeEach, vi } from "vitest";
import type { EmailDocument } from "@/lib/email-document/schema";
import { EmailEditor, EmailEditorEvents, EmailEditorPropsSchema } from "./html";
import { emailExampleDocument, emailExampleVariables } from "./index.preview";

const TestHost = Html.component({
  name: "EmailEditorTestHost",
  props: EmailEditorPropsSchema,
  model: Schema.Null,
  message: EmailEditorEvents,
  events: EmailEditorEvents,
}).make({
  init: () => null,
  update: ($, message) => $.set(null).emit(message),
  view: (h) =>
    EmailEditor(h, {
      props: h.props,
      slots: { preview: h.p.children("Delivery preview") },
      onEmit: { Changed: EmailEditorEvents.Changed },
    }),
});

beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (id: string) => id });
});

afterEach(async () => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  vi.unstubAllGlobals();
});

describe("Effect UI legacy email canvas", () => {
  it.live(
    "supports keyboard reordering, element updates, and editable invalid drafts",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            host.remove();
          }),
        );

        const props = {
          value: emailExampleDocument("en"),
          variables: emailExampleVariables("en"),
          requiredVariables: ["code"],
        };
        let value: EmailDocument = props.value;
        const root = yield* BrowserHost.mountEffect(TestHost, props, host, {
          onEmit: (event) => {
            value = event.value;
          },
        });
        yield* Effect.promise(async () => {
          const view = within(host);
          expect(
            await view.findByRole("textbox", { name: "Subject" }),
          ).toBeDefined();
          fireEvent.click(view.getByRole("tab", { name: "Preview" }));
          await waitFor(() =>
            expect(
              view.getByRole("tabpanel", { name: "Preview" }).textContent,
            ).toContain("Delivery preview"),
          );
          fireEvent.click(view.getByRole("tab", { name: "Design" }));
          await view.findByRole("textbox", { name: "Subject" });
          fireEvent.click(view.getByRole("button", { name: "Branding" }));
          const branding = await within(document.body).findByRole("dialog", {
            name: "Branding",
          });
          const font = within(branding).getByLabelText("Font");
          fireEvent.change(font, { target: { value: "serif" } });
          await waitFor(() => expect(value.appearance.font).toBe("serif"));
          fireEvent.keyDown(font, { key: "Escape" });
          await waitFor(() =>
            expect(
              within(document.body).queryByRole("dialog", {
                name: "Branding",
              }),
            ).toBeNull(),
          );
          root.setProps({ ...props, value });
          fireEvent.keyDown(view.getByRole("button", { name: /^Logo: Drag/ }), {
            key: "ArrowDown",
          });
          await waitFor(() => expect(value.elements[1]?.id).toBe("logo"));
          root.setProps({ ...props, value });
          fireEvent.click(
            view.getByRole("button", { name: "Edit element: Logo" }),
          );
          const field = await view.findByLabelText("Image URL");
          fireEvent.input(field, { target: { value: "not a URL" } });
          await waitFor(() =>
            expect(value.elements[1]).toMatchObject({ src: "not a URL" }),
          );
          root.setProps({ ...props, value });
          await waitFor(() =>
            expect(view.getByRole("alert").textContent).toContain(
              "Fix invalid settings",
            ),
          );
          fireEvent.click(
            view.getByRole("button", { name: "Duplicate element" }),
          );
          await waitFor(() =>
            expect(value.elements.length).toBe(props.value.elements.length + 1),
          );
        });
      }),
  );
});
