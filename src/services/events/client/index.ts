import { Context, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { UiHttpApi } from "effect/ui";
import { AuditLogQuery, EventsApi } from "../api.group";
import {
  EventsQuery,
  SessionIdParams,
  SessionsQuery,
} from "../reporting.schema";

export const makeEventsClient = (
  options?: Parameters<typeof HttpApiClient.make>[1],
) => HttpApiClient.make(EventsApi, options);

class EventsApiClient extends Context.Service<
  EventsApiClient,
  HttpApiClient.ForApi<typeof EventsApi>
>()("Events/ApiClient") {}

const scopeKey = Schema.Redacted(Schema.NonEmptyString);
const target = {
  api: EventsApi,
  client: EventsApiClient,
  group: "events",
} as const;

export class AuditLog extends UiHttpApi.QueryService<AuditLog>()(
  "Events/AuditLog",
  {
    ...target,
    endpoint: "listAudit",
    args: Schema.Struct({ scopeKey, query: AuditLogQuery }),
    request: ({ query }) => ({ query }),
    staleTime: 0,
  },
) {}

export class EventsList extends UiHttpApi.QueryService<EventsList>()(
  "Events/List",
  {
    ...target,
    endpoint: "listEvents",
    args: Schema.Struct({ scopeKey, query: EventsQuery }),
    request: ({ query }) => ({ query }),
    staleTime: "30 seconds",
  },
) {}

export class SessionsList extends UiHttpApi.QueryService<SessionsList>()(
  "Events/Sessions",
  {
    ...target,
    endpoint: "listSessions",
    args: Schema.Struct({ scopeKey, query: SessionsQuery }),
    request: ({ query }) => ({ query }),
    staleTime: "30 seconds",
  },
) {}

export class SessionDetail extends UiHttpApi.QueryService<SessionDetail>()(
  "Events/Session",
  {
    ...target,
    endpoint: "getSession",
    args: Schema.Struct({ scopeKey, params: SessionIdParams }),
    request: ({ params }) => ({ params }),
    staleTime: "30 seconds",
  },
) {}

const browserClient = (baseUrl: string) =>
  Layer.effect(EventsApiClient, makeEventsClient({ baseUrl })).pipe(
    Layer.provide(FetchHttpClient.layer),
  );

export const auditLogBrowserQueryLayer = (baseUrl: string) =>
  AuditLog.layer.pipe(Layer.provide(browserClient(baseUrl)));

export const eventsBrowserQueryLayer = (baseUrl: string) =>
  Layer.mergeAll(
    AuditLog.layer,
    EventsList.layer,
    SessionsList.layer,
    SessionDetail.layer,
  ).pipe(Layer.provide(browserClient(baseUrl)));
