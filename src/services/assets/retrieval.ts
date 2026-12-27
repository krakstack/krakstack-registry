import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { assetDialect } from "./sql.js";
import {
  AssetChunkSchema,
  AssetNotFound,
  AssetOverviewSchema,
  AssetOutlineEntrySchema,
  AssetScopedReadChunksRequestSchema,
  AssetScopedReadChunkIdsSchema,
  AssetRequestSchema,
  AssetRowSchema,
  TextAssetRow,
  AssetSearchHitSchema,
  AssetScopedSearchRequestSchema,
  AssetOverviewRequestSchema,
  AssetTextChunkInvalid,
  AssetTextVersionChanged,
} from "./api.schema.js";

// Internal service implementation, not a separate service or auth boundary.
export const makeRetrieval = <E, R>({
  batchOnly = false,
  processorVersion,
  supports = () => true,
  startProcessing,
}: {
  batchOnly?: boolean;
  processorVersion: number | null;
  supports?: ((mimeType: string) => boolean) | undefined;
  startProcessing: (
    asset: typeof AssetRowSchema.Type,
  ) => Effect.Effect<void, E, R>;
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const dialect = yield* assetDialect(sql);
    const read = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      batchOnly ? effect : sql.withTransaction(effect);
    const readCurrent = (lock: boolean) =>
      SqlSchema.findOneOption({
        Request: AssetRequestSchema,
        Result: AssetOverviewSchema,
        execute: ({ organizationId, assetId }) => sql`
      SELECT a.id, a.name, a.mime_type, p.id AS processing_id,
        CASE WHEN p.status = 'completed' AND (p.truncated IS NULL OR p.truncated <> false) THEN 'failed'
          ELSE COALESCE(p.status, 'pending') END AS status,
        COALESCE(p.content_byte_size, 0) AS total_bytes,
        (SELECT ${dialect.name === "pg" ? sql`count(*)::integer` : sql`count(*)`} FROM asset_chunks c WHERE c.processing_id = p.id) AS total_chunks,
        CASE WHEN p.status = 'completed' AND (p.truncated IS NULL OR p.truncated <> false)
          THEN 'Incomplete extraction requires reprocessing' ELSE p.failure END AS failure
      FROM assets a LEFT JOIN asset_processings p ON p.asset_id = a.id
        AND p.checksum = a.checksum AND p.mime_type = a.mime_type
        AND p.processor_version = ${processorVersion}
      WHERE a.id = ${assetId} AND a.organization_id = ${organizationId}
      ${lock && dialect.lock !== "writer" ? sql`FOR SHARE OF a` : sql``}
    `,
      });
    const current = readCurrent(true);
    const inspectCurrent = readCurrent(false);
    const overview = Effect.fn("Assets.getOverview")(
      (input: typeof AssetOverviewRequestSchema.Type) =>
        Effect.gen(function* () {
          const request = yield* Schema.decodeEffect(
            AssetOverviewRequestSchema,
          )(input);
          const { outlineOffset = 0 } = request;
          let found = yield* inspectCurrent(request);
          if (Option.isNone(found))
            return yield* new AssetNotFound({ assetId: request.assetId });
          if (processorVersion === null || !supports(found.value.mimeType))
            return {
              ...found.value,
              status:
                processorVersion === null
                  ? ("disabled" as const)
                  : ("unsupported" as const),
              outline: [],
              nextOutlineOffset: null,
            };
          if (!found.value.processingId || found.value.status === "pending") {
            const asset = yield* SqlSchema.findOne({
              Request: AssetRequestSchema,
              Result:
                dialect.rowFormat === "native" ? AssetRowSchema : TextAssetRow,
              execute: ({ assetId, organizationId }) =>
                sql`SELECT * FROM assets WHERE id = ${assetId} AND organization_id = ${organizationId}`,
            })(request);
            yield* startProcessing(asset);
            found = yield* inspectCurrent(request);
          }
          if (Option.isNone(found))
            return yield* new AssetNotFound({ assetId: request.assetId });
          const row = found.value;
          const outline =
            row.status !== "completed"
              ? []
              : yield* SqlSchema.findAll({
                  Request: Schema.Void,
                  Result: AssetOutlineEntrySchema,
                  execute: () => sql`
          WITH sections AS (
            SELECT heading_path, ordinal,
              ordinal + 1 - row_number() OVER (PARTITION BY heading_path ORDER BY ordinal) AS section_group
            FROM asset_chunks WHERE processing_id = ${row.processingId}
          )
          SELECT heading_path, min(ordinal) AS first_ordinal, max(ordinal) AS last_ordinal
          FROM sections GROUP BY heading_path, section_group ORDER BY min(ordinal)
          LIMIT 51 OFFSET ${outlineOffset}
        `,
                })();
          return {
            ...row,
            outline: outline.slice(0, 50),
            nextOutlineOffset: outline.length > 50 ? outlineOffset + 50 : null,
          };
        }),
    );
    const requireCurrent = Effect.fn("Assets.requireCurrentIndex")(function* (
      input: typeof AssetRequestSchema.Type & {
        processingId?: string | undefined;
      },
      byId = false,
    ) {
      const found = yield* current(input);
      if (Option.isNone(found))
        return yield* new AssetNotFound({ assetId: input.assetId });
      if (processorVersion === null)
        return yield* new AssetTextChunkInvalid({
          message: "Asset indexing is disabled",
        });
      if (
        input.processingId !== undefined &&
        found.value.processingId !== input.processingId
      )
        return yield* new AssetTextVersionChanged({ assetId: input.assetId });
      if (
        !found.value.processingId ||
        found.value.status !== "completed" ||
        found.value.totalChunks === 0
      ) {
        return yield* byId
          ? new AssetTextVersionChanged({ assetId: input.assetId })
          : new AssetTextChunkInvalid({
              message: "Asset index is not ready; inspect its overview",
            });
      }
      return { ...found.value, processingId: found.value.processingId };
    });
    const searchChunks = Effect.fn("Assets.searchChunks")(
      (input: typeof AssetScopedSearchRequestSchema.Type) =>
        read(
          Effect.gen(function* () {
            const request = yield* Schema.decodeEffect(
              AssetScopedSearchRequestSchema,
            )(input);
            const { processingId } = yield* requireCurrent(request);
            const offset = request.offset ?? 0;
            const vector =
              request.language === "fr" ? sql`c.search_fr` : sql`c.search_en`;
            const config =
              request.language === "fr"
                ? sql`'french'::regconfig`
                : sql`'english'::regconfig`;
            const hits = yield* SqlSchema.findAll({
              Request: Schema.Void,
              Result: AssetSearchHitSchema,
              execute: () =>
                dialect.name !== "pg"
                  ? sql`
        WITH matches AS (
          SELECT *, instr(lower(content),lower(${request.query})) AS pos,
            row_number() OVER (PARTITION BY heading_path, content ORDER BY ordinal) AS duplicate_rank
          FROM asset_chunks WHERE processing_id = ${processingId}
            ${request.headingPath === undefined ? sql`` : sql`AND heading_path = ${request.headingPath}`}
        ), diverse AS (
          SELECT *, row_number() OVER (PARTITION BY heading_path ORDER BY ordinal) AS section_rank
          FROM matches WHERE duplicate_rank = 1 AND (pos > 0 OR instr(lower(heading_path),lower(${request.query})) > 0)
        )
        SELECT id, processing_id, ordinal, heading_path, byte_start, byte_end, first_page, last_page,
          1 AS score, substr(content, CASE WHEN pos > 400 THEN pos-400 ELSE 1 END,1600) AS snippet
        FROM diverse ORDER BY section_rank, ordinal LIMIT 9 OFFSET ${offset}
      `
                  : sql`
        WITH raw_matches AS (
          SELECT c.*, ts_rank_cd(${vector}, q.query)::float8 AS score
          FROM asset_chunks c, websearch_to_tsquery(${config}, ${request.query}) AS q(query)
           WHERE c.processing_id = ${processingId} AND ${vector} @@ q.query
            ${request.headingPath === undefined ? sql`` : sql`AND c.heading_path = ${request.headingPath}`}
        ), matches AS (
          SELECT DISTINCT ON (heading_path, md5(content)) * FROM raw_matches
          ORDER BY heading_path, md5(content), score DESC, ordinal
        ), diverse AS (
          SELECT *, row_number() OVER (PARTITION BY heading_path ORDER BY score DESC, ordinal) AS section_rank
          FROM matches
        )
        SELECT id, processing_id, ordinal, heading_path, byte_start, byte_end, first_page, last_page, score,
          substring(ts_headline(${config}, content, websearch_to_tsquery(${config}, ${request.query}),
            'StartSel=, StopSel=, MaxWords=60, MinWords=15, MaxFragments=2') FROM 1 FOR 1600) AS snippet
        FROM diverse ORDER BY section_rank, score DESC, ordinal LIMIT 9 OFFSET ${offset}
      `,
            })();
            if (batchOnly) yield* requireCurrent({ ...request, processingId });
            return {
              assetId: request.assetId,
              processingId,
              hits: hits.slice(0, 8),
              nextOffset: hits.length > 8 ? offset + 8 : null,
            };
          }),
        ),
    );
    const readRequest = Schema.Union([
      AssetScopedReadChunksRequestSchema,
      AssetScopedReadChunkIdsSchema,
    ]);
    const readChunks = Effect.fn("Assets.readChunks")(
      (input: typeof readRequest.Type) =>
        read(
          Effect.gen(function* () {
            const request = yield* Schema.decodeEffect(readRequest)(input);
            const overview = yield* requireCurrent(request, "ids" in request);
            const { processingId } = overview;
            let requestedOrdinals: readonly number[];
            if ("ids" in request) {
              const ids = [
                ...new Set(request.ids.map((id) => id.toLowerCase())),
              ];
              const matches = yield* SqlSchema.findAll({
                Request: Schema.Void,
                Result: Schema.Struct({ ordinal: Schema.Int }),
                execute: () => sql`SELECT ordinal FROM asset_chunks
                  WHERE processing_id = ${processingId} AND ${sql.in("id", ids)}`,
              })();
              if (matches.length !== ids.length)
                return yield* new AssetTextVersionChanged({
                  assetId: request.assetId,
                });
              requestedOrdinals = matches.map(({ ordinal }) => ordinal);
            } else {
              requestedOrdinals = request.ordinals;
            }
            if (
              requestedOrdinals.some(
                (ordinal) => ordinal >= overview.totalChunks,
              )
            )
              return yield* new AssetTextChunkInvalid({
                message: "Chunk ordinal is beyond the document",
              });
            const ordinals = [
              ...new Set(
                requestedOrdinals.flatMap((ordinal) =>
                  request.includeNeighbors
                    ? [ordinal - 1, ordinal, ordinal + 1]
                    : [ordinal],
                ),
              ),
            ].filter(
              (ordinal) => ordinal >= 0 && ordinal < overview.totalChunks,
            );
            const chunks = yield* SqlSchema.findAll({
              Request: Schema.Void,
              Result: AssetChunkSchema,
              execute:
                () => sql`SELECT id, processing_id, ordinal, content, heading_path, byte_start, byte_end, first_page, last_page
        FROM asset_chunks WHERE processing_id = ${processingId} AND ${sql.in("ordinal", ordinals)} ORDER BY ordinal`,
            })();
            if (
              chunks.reduce(
                (size, chunk) =>
                  size + new TextEncoder().encode(chunk.content).byteLength,
                0,
              ) >
              128 * 1024
            )
              return yield* new AssetTextChunkInvalid({
                message:
                  "Passage response exceeds the budget; request fewer chunks or omit neighbors",
              });
            if (batchOnly) yield* requireCurrent({ ...request, processingId });
            return {
              assetId: request.assetId,
              processingId,
              chunks,
            };
          }),
        ),
    );
    return { getOverview: overview, searchChunks, readChunks };
  });
