// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";
import { Preview } from "./html/preview";

describe("HTML UnsavedChangesGuard", () => {
  it.live(
    "protects a dirty draft, keeps it on cancellation, and unprotects it after save",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));

        vi.stubGlobal("CSS", {
          escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "\\$&"),
        });
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            host.remove();
            vi.unstubAllGlobals();
          }),
        );

        yield* BrowserHost.mountEffect(Preview, {}, host, {
          head: false,
        });
        yield* Effect.promise(async () => {
          const view = within(host);
          const field = view.getByRole<HTMLInputElement>("textbox");
          fireEvent.input(field, { target: { value: "Unsaved name" } });
          const canUnload = () =>
            window.dispatchEvent(
              new Event("beforeunload", { cancelable: true }),
            );
          await waitFor(() => expect(canUnload()).toBe(false));
          fireEvent.click(view.getByRole("link"));
          fireEvent.click(
            await screen.findByRole("button", { name: "Keep editing" }),
          );
          fireEvent.click(
            await view.findByRole("button", { name: "Save example draft" }),
          );
          expect(field.value).toBe("Unsaved name");
          await waitFor(() => expect(canUnload()).toBe(true));
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
        });
      }),
  );
});
