// @vitest-environment jsdom
import { expect, it } from "@effect/vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { afterEach, beforeEach, vi } from "vitest";
import { Preview } from "./html/preview";

beforeEach(() => {
  vi.stubGlobal("CSS", {
    escape: (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "\\$&"),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
  document.documentElement.classList.remove("light", "dark");
  localStorage.removeItem("theme");
});

it.effect(
  "applies and saves a theme picked with the keyboard, then restores focus",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = document.body.appendChild(document.createElement("div"));
        yield* Effect.addFinalizer(() => Effect.sync(() => target.remove()));
        const root = yield* BrowserHost.mountEffect(Preview, {}, target, {
          head: false,
        });
        yield* root.adopted;
        const page = within(document.body);
        const animated = within(target).getByRole("group", {
          name: "With animation",
        });
        const unanimated = within(target).getByRole("group", {
          name: "Without animation",
        });
        const trigger = within(unanimated).getByRole("button");
        expect(trigger.querySelectorAll("svg")).toHaveLength(1);
        const systemIcon = trigger.querySelector("svg")?.innerHTML;
        trigger.focus();
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        const light = yield* Effect.promise(() =>
          page.findByRole("menuitemradio", { name: "Light" }),
        );
        const dark = page.getByRole("menuitemradio", { name: "Dark" });
        expect(
          page.getByRole("menuitemradio", { name: "System", checked: true }),
        ).toBeDefined();
        yield* Effect.promise(() =>
          waitFor(() => expect(document.activeElement).toBe(light)),
        );
        fireEvent.keyDown(light, { key: "ArrowDown" });
        yield* Effect.promise(() =>
          waitFor(() => expect(document.activeElement).toBe(dark)),
        );
        fireEvent.keyDown(dark, { key: "Enter" });
        yield* Effect.promise(() =>
          waitFor(() => {
            expect(trigger.getAttribute("aria-expanded")).toBe("false");
            expect(document.activeElement).toBe(trigger);
            expect(trigger.querySelector("svg")?.innerHTML).not.toBe(
              systemIcon,
            );
            expect(
              within(animated).getByRole("button").querySelector("svg")
                ?.innerHTML,
            ).toBe(trigger.querySelector("svg")?.innerHTML);
            expect(document.documentElement.classList.contains("dark")).toBe(
              true,
            );
            expect(localStorage.getItem("theme")).toBe("dark");
          }),
        );
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        yield* Effect.promise(() =>
          waitFor(() => {
            expect(trigger.getAttribute("aria-expanded")).toBe("true");
            expect(
              page.getByRole("menuitemradio", { name: "Dark", checked: true }),
            ).toBeDefined();
            expect(document.activeElement).toBe(
              page.getByRole("menuitemradio", { name: "Light" }),
            );
          }),
        );
        fireEvent.keyDown(document.activeElement ?? trigger, { key: "Escape" });
        yield* Effect.promise(() =>
          waitFor(() => {
            expect(trigger.getAttribute("aria-expanded")).toBe("false");
            expect(document.activeElement).toBe(trigger);
          }),
        );
      }),
    ),
);
