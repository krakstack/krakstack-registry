import { expect, it } from "@effect/vitest";
import { Redacted, Schema } from "effect";
import { HttpApiError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import {
  sessionDetails,
  sessionDetailsMessages,
  sessionDetailsResult,
} from "./index";
import { sessionDetailsPreview } from "./index.preview";
import { SessionDetailsQueryProps } from "./schema";
import { eventRows, eventsTableOptions } from "../events-table";
import { eventsPreview } from "../events-table/index.preview";
import { EventsTableQueryProps } from "../events-table/schema";

it("keeps connected event cell overrides out of the list query", () => {
  const scopeKey = Redacted.make("actor:org");
  const cells = [{ value: "path", label: "Help centre" }];
  const props = Schema.decodeSync(EventsTableQueryProps)({
    scopeKey,
    dataById: { "preview-event": cells },
  });
  expect(eventRows({ ...eventsPreview("en"), ...props })[0]?.data).toEqual(
    cells,
  );
  const args = eventsTableOptions.queries.page.args;
  const model = { page: 0, pageSize: 20 };
  expect(args({ props, model })).toEqual(args({ props: { scopeKey }, model }));
});

it("distinguishes missing sessions from permission failures in the view", () => {
  const copy = sessionDetailsMessages("fr");
  expect(
    sessionDetailsResult(copy, AsyncResult.fail(new HttpApiError.NotFound())),
  ).toEqual({ status: "error", text: copy.notFound });
  expect(
    sessionDetailsResult(copy, AsyncResult.fail(new HttpApiError.Forbidden())),
  ).toEqual({ status: "error", text: copy.error });
});

it("shows page views as timeline events and preserves host formatting", () => {
  const detail = sessionDetailsPreview("en");
  const props = Schema.decodeSync(SessionDetailsQueryProps)({
    scopeKey: Redacted.make("actor:org"),
    sessionId: detail.session.id,
    names: [{ value: "pageview", label: "Page opened" }],
    dataById: { "server:2": [{ value: "results", label: "3 matches" }] },
  });
  const { table } = sessionDetails({ ...detail, ...props }, "en");

  expect(table.showSession).toBe(false);
  expect(table.events.map(({ name }) => name)).toEqual(["pageview", "search"]);
  expect(table.names).toEqual([{ value: "pageview", label: "Page opened" }]);
  expect(table.dataById["browser:1"]).toEqual([
    { value: "activity:path", label: "Path: /help" },
    { value: "activity:referrer", label: "Referrer: example.org" },
  ]);
  expect(table.dataById["server:2"]?.map(({ label }) => label)).toEqual([
    "3 matches",
    "Path: /help",
  ]);
});
