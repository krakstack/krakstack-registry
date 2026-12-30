import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";
import { PaginatedResponse } from "@/lib/query";
import { Schema } from "effect";
import { AuditSortId, EventLogRecord, EventQuery } from "./schema";
import {
  EventsQuery,
  PaginatedEvents,
  PaginatedSessions,
  SessionIdParams,
  SessionsQuery,
  SessionView,
} from "./reporting.schema";

const errors = [HttpApiError.Forbidden, HttpApiError.InternalServerError];

export const AuditLogPage = PaginatedResponse(EventLogRecord).annotate({
  identifier: "AuditLogPage",
});

export const AuditLogQuery = EventQuery.check(
  Schema.makeFilter(
    ({ sort }) =>
      sort?.every(({ id }) => Schema.is(AuditSortId)(id)) !== false ||
      "Unsupported audit sort field",
  ),
).annotate({ identifier: "AuditLogQuery" });

/** Audit-only hosts can mount this variant without an analytics service. */
export const EventsAuditApiGroup = HttpApiGroup.make("events")
  .annotate(OpenApi.Title, "Events")
  .annotate(
    OpenApi.Description,
    "Review recorded activity for the active organization.",
  )
  .add(
    HttpApiEndpoint.get("listAudit", "/events/audit", {
      query: AuditLogQuery,
      success: AuditLogPage,
      error: errors,
    })
      .annotate(
        OpenApi.Summary,
        "List audit events for the active organization",
      )
      .annotate(
        OpenApi.Description,
        "Return a filtered, sorted page of audit log entries.",
      ),
  );

/** Hosts must attach their verified actor middleware before registering this group. */
export const EventsApiGroup = EventsAuditApiGroup.add(
  HttpApiEndpoint.get("listEvents", "/events", {
    query: EventsQuery,
    success: PaginatedEvents,
    error: errors,
  })
    .annotate(OpenApi.Summary, "List analytics events")
    .annotate(
      OpenApi.Description,
      "Return a page of recorded events matching the analytics query.",
    ),
  HttpApiEndpoint.get("listSessions", "/events/sessions", {
    query: SessionsQuery,
    success: PaginatedSessions,
    error: errors,
  })
    .annotate(OpenApi.Summary, "List analytics sessions")
    .annotate(
      OpenApi.Description,
      "Return a page of sessions matching the selected filters.",
    ),
  HttpApiEndpoint.get("getSession", "/events/sessions/:sessionId", {
    params: SessionIdParams,
    success: SessionView,
    error: [...errors, HttpApiError.NotFound],
  })
    .annotate(OpenApi.Summary, "Get an analytics session and its activity")
    .annotate(
      OpenApi.Description,
      "Look up a session by ID and return the events associated with it.",
    ),
);

/** Browser contract. Servers bind EventsApiGroup against their own root API. */
export const EventsApi = HttpApi.make("EventsApi")
  .annotate(OpenApi.Title, "Events API")
  .annotate(
    OpenApi.Description,
    "Query the audit log, analytics events and sessions.",
  )
  .add(EventsApiGroup)
  .prefix("/api");
