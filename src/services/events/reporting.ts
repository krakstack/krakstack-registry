import { Context, Effect, Layer, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { eventsDialect } from "./sql";
import {
  AnalyticsCount,
  EventRecord,
  EventsQuery,
  SessionActivity,
  SessionIdParams,
  SessionRecord,
  SessionsQuery,
  SessionSummary,
  TextEventRecord,
  TextSessionSummary,
  TextSessionRecord,
  TextSessionActivity,
} from "./reporting.schema";

const dayStart = (date: string) => Date.parse(`${date}T00:00:00.000Z`);
const pageResult = <A>(
  query: SessionsQuery,
  data: readonly A[],
  total: number,
) => ({
  data,
  meta: {
    page: query.page,
    pageSize: query.pageSize,
    total,
    pageCount: Math.ceil(total / query.pageSize),
  },
});

export class EventsReporting extends Context.Service<EventsReporting>()(
  "krakstack/EventsReporting",
  {
    make: Effect.fnUntraced(function* ({
      serviceName,
    }: {
      readonly serviceName: string;
    }) {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms();
      const dialect = yield* eventsDialect(sql);
      const native = dialect === "pg";
      const attrs = sql`json_extract(nullif(payload_json,''),'$.resourceLogs[0].scopeLogs[0].logRecords[0].attributes')`;
      const each =
        dialect === "mysql"
          ? sql`JSON_TABLE(nullif(payload_json,''),'$.resourceLogs[0].scopeLogs[0].logRecords[0].attributes[*]' COLUMNS (k VARCHAR(128) PATH '$.key', v JSON PATH '$.value', txt TEXT PATH '$.value.stringValue')) attr`
          : sql`json_each(${attrs}) attr`;
      const key =
        dialect === "mysql"
          ? sql`attr.k`
          : sql`json_extract(attr.value,'$.key')`;
      // Search OTLP scalar values, including array elements, without matching
      // the encoding's field names (e.g. "boolValue").
      const mysqlValues = sql`json_extract(attr.v, '$**.stringValue',
        '$**.intValue', '$**.doubleValue', '$**.boolValue')`;
      const text = (name: string) =>
        dialect === "mysql"
          ? sql`(SELECT attr.txt FROM ${each} WHERE ${key}=${name} LIMIT 1)`
          : sql`(SELECT json_extract(attr.value,'$.value.stringValue') FROM ${each} WHERE ${key}=${name} LIMIT 1)`;
      const fields = {
        browser: "browser.name",
        os: "os.name",
        device: "device.type",
        language: "browser.language",
        country: "geo.country.iso_code",
        region: "geo.region.iso_code",
        city: "geo.locality.name",
      };
      const url = native
        ? sql`attributes->>'url.path'`
        : dialect === "mysql"
          ? sql`url_path`
          : text("url.path");
      const eventId = sql`concat_ws(':',source,event_id)`;
      const created = native
        ? sql`to_timestamp(occurred_at/1000)`
        : sql`occurred_at`;

      // Events persists exactly one OTLP record per row. Scope the projection
      // before reporting, and don't return raw payloads or identity attributes.
      const rows = (organizationId: string, search?: string) =>
        dialect === "mysql"
          ? sql`
        SELECT event_id,source,session_id,event_name,event_type,occurred_at,
          CAST(${attrs} AS CHAR CHARACTER SET utf8mb4) AS properties,
          ${sql.join(", ", false)(Object.entries({ ...fields, url_path: "url.path", referrer: "url.referrer" }).map(([k, v]) => sql`max(CASE WHEN attr.k=${v} THEN attr.txt END) AS ${sql(k)}`))},
          ${
            search
              ? sql`max(CASE WHEN attr.k LIKE 'app.%' AND attr.k NOT LIKE 'app.actor.%'
            AND attr.k NOT LIKE 'app.auth.%' AND attr.k NOT LIKE 'app.event.%'
            THEN instr(lower(CAST(${mysqlValues} AS CHAR CHARACTER SET utf8mb4)),lower(${search})) ELSE 0 END)`
              : sql`0`
          } AS matched
        FROM events JOIN ${each} ON TRUE WHERE service_name=${serviceName} AND organization_id=${organizationId}
        GROUP BY service_name,source,event_id
        HAVING max(CASE WHEN attr.k='app.event.category' THEN attr.txt END)='analytics'`
          : !native
            ? sql`
        SELECT event_id,source,session_id,event_name,event_type,occurred_at,payload_json,
          ${attrs} AS properties
        FROM events WHERE service_name=${serviceName} AND organization_id=${organizationId}
          AND ${text("app.event.category")}='analytics'`
            : sql`
        SELECT event_id, source, session_id, event_name, event_type, occurred_at,
          attrs.values AS attributes,
          COALESCE((SELECT jsonb_object_agg(substring(key FROM 5), value)
            FROM jsonb_each(attrs.values)
            WHERE key LIKE 'app.%' AND key NOT LIKE 'app.actor.%'
              AND key NOT LIKE 'app.auth.%' AND key NOT LIKE 'app.event.%'), '{}'::jsonb) AS properties
        FROM events e
        CROSS JOIN LATERAL (
          SELECT jsonb_object_agg(attribute->>'key', CASE
            WHEN attribute->'value' ? 'arrayValue' THEN (
              SELECT COALESCE(jsonb_agg(COALESCE(item->'stringValue', item->'doubleValue',
                item->'boolValue', to_jsonb((item->>'intValue')::numeric))),
                '[]'::jsonb)
              FROM jsonb_array_elements(attribute->'value'->'arrayValue'->'values') item
            )
            ELSE COALESCE(attribute->'value'->'stringValue', attribute->'value'->'doubleValue',
              attribute->'value'->'boolValue', to_jsonb((attribute->'value'->>'intValue')::numeric))
            END) AS values
          FROM jsonb_array_elements(e.payload_json->'resourceLogs'->0->'scopeLogs'->0->'logRecords'->0->'attributes') attribute
        ) attrs
        WHERE e.service_name = ${serviceName} AND e.organization_id = ${organizationId}
          AND attrs.values->>'app.event.category' = 'analytics'`;

      const sessions = (rowsQuery: ReturnType<typeof rows>) => {
        if (!native) {
          const join = sql.join(", ", false);
          const keys = Object.keys(fields);
          return sql`SELECT session_id AS id, ${join(keys.map((k) => sql`max(${sql(k)}) AS ${sql(k)}`))},
            NULL AS screen,NULL AS hostname,NULL AS "distinctId", min(occurred_at) AS "firstAt", max(occurred_at) AS "lastAt",
            1 AS visits,count(CASE WHEN event_type='page' THEN 1 END) AS views,count(CASE WHEN event_type<>'page' THEN 1 END) AS events,
            floor((max(occurred_at)-min(occurred_at))/1000) AS "totalTime"
            FROM (SELECT session_id,occurred_at,event_type,${join(
              keys.map(
                (k) => sql`first_value(${sql(k)}) OVER
              (PARTITION BY session_id ORDER BY (${sql(k)} IS NULL),occurred_at DESC,source,event_id DESC) AS ${sql(k)}`,
              ),
            )}
              FROM (SELECT session_id,occurred_at,event_type,source,event_id,${join(Object.entries(fields).map(([k, v]) => sql`nullif(trim(${dialect === "mysql" ? sql(k) : text(v)}),'') AS ${sql(k)}`))}
                FROM (${rowsQuery}) scoped WHERE session_id IS NOT NULL) extracted) ranked GROUP BY session_id`;
        }
        const latest = (key: string) => sql`
          (array_agg(attributes->>${key} ORDER BY occurred_at DESC, source, event_id DESC)
            FILTER (WHERE NULLIF(BTRIM(attributes->>${key}), '') IS NOT NULL))[1]`;
        return sql`
          SELECT session_id AS id, ${latest("browser.name")} AS browser,
            ${latest("os.name")} AS os, ${latest("device.type")} AS device,
            NULL::text AS screen, ${latest("browser.language")} AS language,
            ${latest("geo.country.iso_code")} AS country, ${latest("geo.region.iso_code")} AS region,
            ${latest("geo.locality.name")} AS city, NULL::text AS hostname, NULL::text AS "distinctId",
            to_timestamp(MIN(occurred_at)/1000) AS "firstAt",
            to_timestamp(MAX(occurred_at)/1000) AS "lastAt",
            1::integer AS visits, COUNT(*) FILTER (WHERE event_type = 'page')::integer AS views,
            COUNT(*) FILTER (WHERE event_type <> 'page')::integer AS events,
            FLOOR((MAX(occurred_at)-MIN(occurred_at))/1000)::integer AS "totalTime"
          FROM (${rowsQuery}) a WHERE session_id IS NOT NULL GROUP BY session_id`;
      };
      // Each reporting operation already owns the span for its page query.
      const readPage = Effect.fnUntraced(function* <
        A extends
          | typeof EventRecord
          | typeof SessionSummary
          | typeof TextEventRecord
          | typeof TextSessionSummary,
      >(
        query: SessionsQuery,
        relation: ReturnType<typeof rows>,
        schema: A,
        select: ReturnType<typeof rows>,
        order: ReturnType<typeof rows>,
      ) {
        const { total } = yield* SqlSchema.findOne({
          Request: Schema.Void,
          Result: AnalyticsCount,
          execute: () =>
            sql`SELECT ${native ? sql`COUNT(*)::integer` : sql`COUNT(*)`} AS total FROM (${relation}) visible`,
        })();
        const offset = query.page * query.pageSize;
        const data =
          offset >= total
            ? []
            : yield* SqlSchema.findAll({
                Request: Schema.Void,
                Result: schema,
                execute: () => sql`SELECT ${select} FROM (${relation}) visible
            ORDER BY ${order} LIMIT ${query.pageSize} OFFSET ${offset}`,
              })();
        return pageResult<A["Type"]>(query, data, total);
      });

      const listEvents = Effect.fn("EventsReporting.listEvents")(
        function* (input: {
          readonly organizationId: string;
          readonly query: EventsQuery;
        }) {
          const { organizationId, query } = input;
          const dates = (from?: string, to?: string) => [
            ...(from === undefined
              ? []
              : [sql`occurred_at >= ${dayStart(from)}`]),
            ...(to === undefined
              ? []
              : [sql`occurred_at < ${dayStart(to) + 86_400_000}`]),
          ];
          const search = query.globalFilter?.trim();
          const conditions = [
            sql`TRUE`,
            ...dates(query.startDate, query.endDate),
            ...(query.event === undefined
              ? []
              : [sql`event_name = ${query.event}`]),
            ...(search
              ? [
                  dialect === "mysql"
                    ? sql`(instr(lower(concat_ws(' ',event_name,session_id,url_path)),lower(${search}))>0 OR matched>0)`
                    : !native
                      ? sql`(instr(lower(concat_ws(' ',event_name,session_id,${url})),lower(${search}))>0 OR EXISTS (
                    SELECT 1 FROM ${each} WHERE ${key} LIKE 'app.%' AND ${key} NOT LIKE 'app.actor.%'
                    AND ${key} NOT LIKE 'app.auth.%' AND ${key} NOT LIKE 'app.event.%'
                    AND EXISTS (SELECT 1 FROM json_tree(attr.value,'$.value') leaf
                      WHERE leaf.atom IS NOT NULL AND instr(lower(
                        CASE WHEN leaf.type IN ('true','false') THEN leaf.type ELSE leaf.atom END
                      ),lower(${search}))>0)))`
                      : sql`(
                  strpos(lower(concat_ws(' ', event_name, session_id, attributes->>'url.path')), lower(${search})) > 0
                  OR EXISTS (SELECT 1 FROM jsonb_each_text(properties) p
                    WHERE strpos(lower(p.value), lower(${search})) > 0)
                )`,
                ]
              : []),
            ...(query.filters ?? []).flatMap((filter) => {
              if (filter.id === "createdAt" && filter.kind === "date")
                return dates(filter.from, filter.to);
              if (filter.id === "name" && filter.kind === "values")
                return [
                  sql.or(
                    filter.values.map((value) => sql`event_name = ${value}`),
                  ),
                ];
              return [];
            }),
          ];
          return yield* readPage(
            query,
            sql`SELECT * FROM (${rows(organizationId, search)}) a WHERE ${sql.and(conditions)}`,
            native ? EventRecord : TextEventRecord,
            sql`${eventId} AS id, session_id AS "sessionId", event_name AS name,
            COALESCE(${url},'') AS "urlPath",
            ${created} AS "createdAt", properties`,
            sql`occurred_at DESC, source, event_id DESC`,
          );
        },
      );
      const listSessions = Effect.fn("EventsReporting.listSessions")(
        function* (input: {
          readonly organizationId: string;
          readonly query: SessionsQuery;
        }) {
          const { organizationId, query } = input;
          const filter = query.globalFilter?.trim();
          const predicate = filter
            ? sql`${native ? sql`strpos` : sql`instr`}(lower(concat_ws(' ', id, city, region, country, browser, os, device)), lower(${filter})) > 0`
            : sql`TRUE`;
          return yield* readPage(
            query,
            sql`SELECT * FROM (${sessions(rows(organizationId))}) s WHERE ${predicate}`,
            native ? SessionSummary : TextSessionSummary,
            sql`*`,
            sql`${sql("lastAt")} DESC, id`,
          );
        },
      );
      const getSession = Effect.fn("EventsReporting.getSession")(
        function* (input: {
          readonly organizationId: string;
          readonly params: SessionIdParams;
        }) {
          const activityRows = sql`SELECT * FROM (${rows(input.organizationId)}) a
          WHERE session_id = ${input.params.sessionId}`;
          const session = yield* SqlSchema.findOneOption({
            Request: Schema.Void,
            Result: native ? SessionRecord : TextSessionRecord,
            execute: () => sessions(activityRows),
          })();
          if (Option.isNone(session)) return null;
          const activity = yield* SqlSchema.findAll({
            Request: Schema.Void,
            Result: native ? SessionActivity : TextSessionActivity,
            execute: () => sql`SELECT ${eventId} AS id,
            CASE WHEN event_type = 'page' THEN 'pageview' ELSE event_name END AS type,
            event_name AS name, COALESCE(${url},'') AS "urlPath",
            NULL AS "urlQuery", ${native ? sql`attributes->>'url.referrer'` : dialect === "mysql" ? sql`referrer` : text("url.referrer")} AS "referrerDomain",
            session_id AS "visitId", properties, ${created} AS "createdAt"
            FROM (${activityRows}) a ORDER BY occurred_at, source, event_id`,
          })();
          return { session: session.value, activity };
        },
      );

      return { listEvents, listSessions, getSession };
    }),
  },
) {
  /** Provide the migrated database used by Events. */
  static layer(options: { readonly serviceName: string }) {
    return Layer.effect(this, this.make(options));
  }
}
