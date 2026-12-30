// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { Effect, Stream } from "effect";
import { Component } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";
import {
  makeMapMenu,
  MapMenuMode,
  MapMenuPresentation,
  SaveMapSelection,
  type MapMenuProps,
  type MapViewportHost,
} from "./html";
import { initialPlace, findPreviewPlaces } from "./index.preview";
import { Preview } from "./html/preview";

const mount = Effect.gen(function* () {
  vi.stubGlobal("CSS", {
    escape: (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "\\$&"),
  });
  const previous = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollIntoView",
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  const host = document.body.appendChild(document.createElement("form"));
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      host.remove();
      // Kit restores focus on the next animation frame after the dialog goes away.
      yield* Effect.promise(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      if (previous)
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollIntoView",
          previous,
        );
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      vi.unstubAllGlobals();
    }),
  );
  return host;
});

describe("Effect HTML MapMenu", () => {
  it.live(
    "fits and zooms the host map, leaves point mode without radius controls, and releases the canvas",
    () =>
      Effect.gen(function* () {
        const acquired = vi.fn();
        const released = vi.fn();
        const update = vi.fn();
        const zoom = vi.fn();
        const fit = vi.fn();
        const viewport: MapViewportHost = {
          mount: (node) =>
            Effect.acquireRelease(
              Effect.sync(() => {
                acquired(node);
                return {
                  status: Stream.make("ready" as const),
                  update: (viewport) => Effect.sync(() => update(viewport)),
                  zoom: (direction) => Effect.sync(() => zoom(direction)),
                  fitSelection: Effect.sync(fit),
                };
              }),
              () => Effect.sync(released),
            ),
        };
        const Picker = makeMapMenu(viewport).pipe(
          Component.provide(SaveMapSelection.layerFromSave(() => Effect.void)),
        );
        yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* mount;
            const props: MapMenuProps = {
              presentation: MapMenuPresentation.Inline,
              mode: MapMenuMode.Radius,
              input: initialPlace.label,
              selectedLocation: initialPlace,
              suggestions: [],
              radiusKm: 10,
              locale: "en",
            };
            const root = yield* BrowserHost.mountEffect(Picker, props, host, {
              head: false,
            });
            yield* Effect.promise(async () => {
              const view = within(host);
              fireEvent.click(
                await view.findByRole("button", { name: "Show selected area" }),
              );
              await waitFor(() => expect(fit).toHaveBeenCalledTimes(1));
              fireEvent.click(view.getByRole("button", { name: "Zoom in" }));
              await waitFor(() =>
                expect(zoom).toHaveBeenCalledExactlyOnceWith("in"),
              );
              expect(update).toHaveBeenCalledWith(
                expect.objectContaining({
                  radiusKm: 10,
                  center: initialPlace.center,
                }),
              );
              root.setProps({
                ...props,
                mode: MapMenuMode.Point,
                radiusKm: undefined,
                input: "editing",
              });
              await waitFor(() =>
                expect(
                  view.queryByRole("button", { name: "Show selected area" }),
                ).toBeNull(),
              );
              expect(
                view.queryByRole("combobox", { name: "Search within" }),
              ).toBeNull();
              root.setProps({
                ...props,
                showMap: false,
                confirmation: "selection",
                showCurrentLocation: false,
                canUseCurrentLocation: true,
              });
              await waitFor(() =>
                expect(
                  host.querySelector('[data-slot="map-menu-map"]'),
                ).toBeNull(),
              );
              expect(view.queryByRole("button", { name: "Cancel" })).toBeNull();
              expect(
                view.queryByRole("button", { name: "Use my location" }),
              ).toBeNull();
              expect(acquired).toHaveBeenCalledTimes(1);
            });
          }),
        );
        expect(released).toHaveBeenCalledTimes(1);
      }),
  );

  it.live(
    "selects a suggestion by keyboard and saves the same shared inline demo draft",
    () =>
      Effect.gen(function* () {
        const host = yield* mount;
        yield* BrowserHost.mountEffect(Preview, {}, host, {
          head: false,
        });
        yield* Effect.promise(async () => {
          const view = within(
            screen.getByRole("group", { name: "Choose your location" }),
          );
          const search = view.getByRole<HTMLInputElement>("combobox", {
            name: "City or address",
          });
          search.focus();
          fireEvent.input(search, {
            target: { value: "Cal" },
            inputType: "insertText",
          });
          await view.findByRole("option", {
            name: findPreviewPlaces("Cal")[0]!.label,
          });
          fireEvent.keyDown(search, { key: "ArrowDown" });
          await waitFor(() =>
            expect(search.getAttribute("aria-activedescendant")).toBeTruthy(),
          );
          expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);
          await waitFor(() =>
            expect(search.value).toBe("Calgary, Alberta, Canada"),
          );
          fireEvent.click(
            view.getByRole("button", { name: "Use this location" }),
          );
          await waitFor(() =>
            expect(
              within(host)
                .getAllByRole("status")
                .some((element) => /Calgary/.test(element.textContent ?? "")),
            ).toBe(true),
          );
          await waitFor(() =>
            expect(search.getAttribute("aria-expanded")).toBe("false"),
          );
        });
      }),
  );

  it.live(
    "keeps a failed dialog save open and blocks dismissal while saving",
    () =>
      Effect.gen(function* () {
        let fail: (() => void) | undefined;
        const save = vi.fn(() =>
          Effect.callback<void, string>((resume) => {
            fail = () => resume(Effect.fail("failed"));
          }),
        );
        const Picker = makeMapMenu({
          mount: () =>
            Effect.succeed({
              status: Stream.make("ready"),
              update: () => Effect.void,
              zoom: () => Effect.void,
              fitSelection: Effect.void,
            }),
        }).pipe(Component.provide(SaveMapSelection.layerFromSave(save)));
        const host = yield* mount;
        yield* BrowserHost.mountEffect(
          Picker,
          {
            open: true,
            mode: MapMenuMode.Point,
            input: initialPlace.label,
            selectedLocation: initialPlace,
            suggestions: [],
            locale: "en",
          },
          host,
          { head: false },
        );
        yield* Effect.promise(async () => {
          const dialog = await screen.findByRole("dialog");
          const view = within(dialog);
          fireEvent.click(
            view.getByRole("button", { name: "Use this location" }),
          );
          await waitFor(() =>
            expect(
              view.getByRole<HTMLButtonElement>("button", {
                name: "Cancel",
              }).disabled,
            ).toBe(true),
          );
          fireEvent.keyDown(dialog, { key: "Escape" });
          expect(save).toHaveBeenCalledExactlyOnceWith({
            location: initialPlace,
          });
          fail?.();
          await view.findByText("Your location could not be saved. Try again.");
          expect(view.getByRole<HTMLInputElement>("combobox").value).toBe(
            initialPlace.label,
          );
          expect(
            view.getByRole<HTMLButtonElement>("button", {
              name: "Use this location",
            }).disabled,
          ).toBe(false);
        });
      }),
  );
});
