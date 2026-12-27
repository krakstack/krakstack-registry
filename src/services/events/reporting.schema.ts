import { DateTime, Option, Schema, SchemaGetter } from "effect";
import { AttributeValue } from "./schema";
import { FilterSchema } from "@/components/filter/schema";
import {
  PaginatedResponse,
  PaginationSchema,
} from "@/components/pagination/schema";

const nullableText = Schema.NullOr(Schema.String);
const EventName = Schema.NonEmptyString;
const Scalar = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]);
export const EventProperty = Schema.NullOr(
  Schema.Union([Scalar, Schema.Array(Scalar)]),
).annotate({ identifier: "AnalyticsEventProperty" });
const properties = Schema.Record(Schema.String, EventProperty);
const scalar = (
  value: Exclude<typeof AttributeValue.Type, { readonly arrayValue: unknown }>,
) =>
  "intValue" in value
    ? Number(value.intValue)
    : "doubleValue" in value
      ? value.doubleValue
      : "boolValue" in value
        ? value.boolValue
        : value.stringValue;
const reportProperties = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ key: Schema.String, value: AttributeValue })),
)
  .pipe(
    Schema.decodeTo(properties, {
      decode: SchemaGetter.transform((attributes) =>
        Object.fromEntries(
          attributes
            .filter(({ key }) => /^app\.(?!(actor|auth|event)\.)/.test(key))
            .map(({ key, value }) => [
              key.slice(4),
              "arrayValue" in value
                ? value.arrayValue.values.map(scalar)
                : scalar(value),
            ]),
        ),
      ),
      encode: SchemaGetter.forbiddenEncoding,
    }),
  )
  .annotate({ identifier: "ReportProperties" });

export const EventRecord = Schema.Struct({
  id: Schema.String,
  sessionId: nullableText,
  name: EventName,
  urlPath: Schema.String,
  createdAt: Schema.Date,
  properties,
}).annotate({ identifier: "AnalyticsEventRecord" });

const sessionFields = {
  id: Schema.String,
  browser: nullableText,
  os: nullableText,
  device: nullableText,
  screen: nullableText,
  language: nullableText,
  country: nullableText,
  region: nullableText,
  city: nullableText,
  firstAt: Schema.Date,
  lastAt: Schema.Date,
  visits: Schema.Int,
  views: Schema.Int,
};
export const SessionSummary = Schema.Struct({
  ...sessionFields,
  hostname: nullableText,
}).annotate({ identifier: "AnalyticsSessionSummary" });
export const SessionRecord = Schema.Struct({
  ...sessionFields,
  distinctId: nullableText,
  events: Schema.Int,
  totalTime: Schema.Int,
}).annotate({ identifier: "AnalyticsSessionRecord" });
export const SessionActivity = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  name: nullableText,
  urlPath: Schema.String,
  urlQuery: nullableText,
  referrerDomain: nullableText,
  visitId: nullableText,
  properties,
  createdAt: Schema.Date,
}).annotate({ identifier: "AnalyticsSessionActivity" });
export const TextEventRecord = Schema.Struct({
  ...EventRecord.fields,
  createdAt: Schema.DateFromMillis,
  properties: reportProperties,
}).annotate({ identifier: "TextEventRecord" });
export const TextSessionActivity = Schema.Struct({
  ...SessionActivity.fields,
  createdAt: Schema.DateFromMillis,
  properties: reportProperties,
}).annotate({ identifier: "TextSessionActivity" });
const millis = {
  firstAt: Schema.DateFromMillis,
  lastAt: Schema.DateFromMillis,
};
export const TextSessionSummary = Schema.Struct({
  ...SessionSummary.fields,
  ...millis,
}).annotate({ identifier: "TextSessionSummary" });
export const TextSessionRecord = Schema.Struct({
  ...SessionRecord.fields,
  ...millis,
}).annotate({ identifier: "TextSessionRecord" });
export const SessionView = Schema.Struct({
  session: SessionRecord,
  activity: Schema.Array(SessionActivity),
}).annotate({ identifier: "AnalyticsSessionView" });

const EventDate = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  Schema.makeFilter((value) =>
    Option.exists(
      DateTime.make(value),
      (date) => DateTime.formatIsoDateUtc(date) === value,
    ),
  ),
);
export const EventsQuery = Schema.Struct({
  ...PaginationSchema.fields,
  ...FilterSchema.fields,
  event: Schema.optional(EventName),
  startDate: Schema.optional(EventDate),
  endDate: Schema.optional(EventDate),
}).annotate({ identifier: "AnalyticsEventsQuery" });
export const SessionsQuery = Schema.Struct({
  ...PaginationSchema.fields,
  globalFilter: FilterSchema.fields.globalFilter,
}).annotate({ identifier: "AnalyticsSessionsQuery" });
export const SessionIdParams = Schema.Struct({
  sessionId: Schema.NonEmptyString,
}).annotate({ identifier: "AnalyticsSessionIdParams" });
export const PaginatedEvents = PaginatedResponse(EventRecord).annotate({
  identifier: "PaginatedAnalyticsEvents",
});
export const PaginatedSessions = PaginatedResponse(SessionSummary).annotate({
  identifier: "PaginatedAnalyticsSessions",
});

export const AnalyticsCount = Schema.Struct({ total: Schema.Int }).annotate({
  identifier: "AnalyticsCount",
});
export type EventsQuery = typeof EventsQuery.Type;
export type SessionsQuery = typeof SessionsQuery.Type;
export type SessionIdParams = typeof SessionIdParams.Type;
export type EventRecord = typeof EventRecord.Type;
export type SessionSummary = typeof SessionSummary.Type;
