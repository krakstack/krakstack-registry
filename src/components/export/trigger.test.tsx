// @vitest-environment jsdom
import { expect, it } from "@effect/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Effect, Schema } from "effect";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";
import { ExportButton as HtmlExportButton } from "./html";
import { ExportButton } from "./react";

afterEach(cleanup);

it("opens React Export from the supplied button and disables it while pending", async () => {
  const trigger = <button type="button">Download results</button>;
  const { rerender } = render(<ExportButton data={[]} trigger={trigger} />);
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Download results",
  });
  fireEvent.keyDown(button, { key: "ArrowDown" });
  expect(await screen.findByRole("menu")).toBeDefined();
  rerender(<ExportButton data={[]} trigger={trigger} pending />);
  expect(button.disabled).toBe(true);
});

it("delegates React exports and allows retry after a failed request", async () => {
  const request = Promise.withResolvers<void>();
  const onRequest = vi.fn().mockReturnValueOnce(request.promise);
  render(
    <ExportButton formats={["csv"]} fileName="report" onRequest={onRequest} />,
  );
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Export",
  });

  fireEvent.keyDown(button, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  expect(onRequest).toHaveBeenCalledExactlyOnceWith({
    format: "csv",
    fileName: "report",
  });
  expect(button.disabled).toBe(true);

  request.reject(new Error("Unavailable"));
  expect(await screen.findByRole("alert")).toBeDefined();
  expect(button.disabled).toBe(false);

  fireEvent.keyDown(button, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  expect(onRequest).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(screen.queryByRole("alert")).toBeNull();
});

const HtmlExportPreview = Html.component({
  name: "CustomExportTriggerTest",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: () => null,
  view: (h) =>
    HtmlExportButton(h, {
      props: { data: [], label: "Download results", customTrigger: true },
      slots: { trigger: h.span("Custom trigger contents") },
    }),
});

it.effect("forwards the HTML trigger slot through ExportButton", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HtmlExportPreview, {});
    const button = HtmlLocator.role("button", { name: "Download results" });
    yield* play.expect(button).toHaveText(/Custom trigger contents/);
    yield* play.click(button);
    yield* play.expect(button).toHaveAttribute("aria-expanded", "true");
  }).pipe(Effect.provide(TestHost.layer())),
);

const HtmlManualExport = Html.component({
  name: "ManualExportTest",
  model: Schema.String,
  message: Schema.String,
}).make({
  init: () => "",
  update: (_, result) => result,
  view: (h, result) =>
    h.div.children(
      HtmlExportButton(h, {
        props: { formats: ["xlsx"] },
        onEmit: {
          Requested: ({ format, fileName }) => `${fileName}.${format}`,
        },
      }),
      h.p.attr("role", "status").children(result),
    ),
});

it.effect("emits a manual HTML export request when data is omitted", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HtmlManualExport, {});
    yield* play.click(HtmlLocator.role("button", { name: "Export" }));
    yield* play.click(HtmlLocator.role("menuitem", { name: "XLSX" }));
    yield* play.expect(HtmlLocator.role("status")).toHaveText("export.xlsx");
    yield* play.expect(HtmlLocator.role("alert")).toHaveCount(0);
  }).pipe(Effect.provide(TestHost.layer())),
);
