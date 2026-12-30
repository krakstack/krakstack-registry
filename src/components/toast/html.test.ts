// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { Preview } from "./html/preview";

describe("HTML ToastProvider", () => {
  it.live(
    "routes an action to its scoped manager and replaces a progress toast",
    () =>
      Effect.gen(function* () {
        const host = document.body.appendChild(document.createElement("div"));

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            host.remove();
          }),
        );

        yield* BrowserHost.mountEffect(Preview, {}, host, {
          head: false,
        });
        yield* Effect.promise(async () => {
          const view = within(host);
          fireEvent.click(
            view.getByRole("button", { name: "Toast with action" }),
          );
          expect(
            await view.findByRole("button", {
              name: "Dismiss notification",
              hidden: true,
            }),
          ).toBeTruthy();
          fireEvent.click(
            await view.findByRole("button", { name: "Undo", hidden: true }),
          );
          await waitFor(() =>
            expect(view.getAllByText(/restored/i).length).toBeGreaterThan(0),
          );
          fireEvent.click(
            view.getByRole("button", { name: "Start loading toast" }),
          );
          fireEvent.click(
            await view.findByRole("button", { name: "Finish sample export" }),
          );
          expect(await view.findByText("Sample export ready")).toBeTruthy();
          await waitFor(() =>
            expect(host.querySelector("[data-type=loading]")).toBeNull(),
          );
        });
      }),
  );
});
