// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";
import { Preview } from "./html/preview";

describe("HTML NotificationMenu", () => {
  it.live(
    "marks the inbox read on open and moves archived records between tabs",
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
          fireEvent.click(
            view.getByRole("button", { name: "4 unread notifications" }),
          );
          await waitFor(() =>
            expect(
              view.getByRole("button", { name: "Notifications" }),
            ).toBeTruthy(),
          );
          fireEvent.click(
            await screen.findByRole("button", { name: "Archive all" }),
          );
          await screen.findByText("No new notifications");
          fireEvent.click(screen.getByRole("tab", { name: "Archived" }));
          await waitFor(() =>
            expect(screen.getAllByRole("link")).toHaveLength(5),
          );
        });
      }),
  );
});
