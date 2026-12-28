import { Effect, Option, Schema } from "effect";
import { SqlSchema, type SqlClient } from "effect/sql";
import type { AssetDialect } from "./sql.js";
import {
  AssetListRequestSchema,
  AssetOrganizationRequestSchema,
  AssetRequestSchema,
  AssetRenameRequestSchema,
  AssetNotFound,
  AssetRowSchema,
  TextAssetRow,
  AssetStatsSchema,
} from "./api.schema.js";

export const packageKey = (organizationId: string, executionId: string) =>
  `organizations/${organizationId}/packages/${executionId}`;

export const makeAssetCatalog = (
  sql: SqlClient.SqlClient,
  dialect: AssetDialect,
) => {
  const { mime, position, timestamp } = dialect;
  const row = dialect.rowFormat === "native" ? AssetRowSchema : TextAssetRow;
  const listFilter = ({ search, kind }: typeof AssetListRequestSchema.Type) => {
    const name = search?.trim().toLowerCase();
    const category = kind
      ? sql`AND CASE
          WHEN lower(mime_type) LIKE 'image/%' THEN 'image'
          WHEN lower(mime_type) LIKE 'video/%' THEN 'video'
          WHEN lower(trim(${mime})) = 'text/vtt' THEN 'caption'
          ELSE 'document'
        END = ${kind}`
      : sql``;
    return sql`TRUE
      ${name ? sql`AND ${position}(lower(name), ${name}) > 0` : sql``}
      ${category}`;
  };
  const aggregates =
    dialect.name === "mysql"
      ? sql`count(*) AS asset_count, CAST(coalesce(sum(byte_size),0) AS DOUBLE) AS storage_used_bytes`
      : sql`CAST(count(*) AS double precision) AS asset_count,
    CAST(coalesce(sum(byte_size), 0) AS double precision) AS storage_used_bytes`;
  const list = SqlSchema.findAll({
    Request: AssetListRequestSchema,
    Result: row,
    execute: (request) =>
      sql`SELECT * FROM assets
        WHERE organization_id = ${request.organizationId} AND ${listFilter(request)}
          ORDER BY updated_at DESC, id DESC`,
  });

  const findAsset = (lock: boolean) =>
    SqlSchema.findOneOption({
      Request: AssetRequestSchema,
      Result: row,
      execute: ({ organizationId, assetId }) =>
        sql`SELECT * FROM assets WHERE id = ${assetId} AND organization_id = ${organizationId} ${lock && dialect.lock !== "writer" ? sql`FOR UPDATE` : sql``}`,
    });

  const stats = SqlSchema.findOne({
    Request: AssetOrganizationRequestSchema,
    Result: AssetStatsSchema,
    execute: ({ organizationId }) =>
      sql`SELECT ${aggregates}
          FROM assets WHERE organization_id = ${organizationId}`,
  });

  const saveName = SqlSchema.findOneOption({
    Request: AssetRenameRequestSchema,
    Result: Schema.Struct({ id: AssetRowSchema.fields.id }),
    execute: ({ organizationId, assetId, name }) => {
      const update = sql`UPDATE assets
        SET updated_at = CASE WHEN name <> ${name} THEN ${timestamp} ELSE updated_at END, name = ${name}
        WHERE id = ${assetId} AND organization_id = ${organizationId}`;
      return !dialect.returning
        ? sql.withTransaction(
            update.pipe(
              Effect.andThen(
                sql`SELECT id FROM assets WHERE id = ${assetId} AND organization_id = ${organizationId}`,
              ),
            ),
          )
        : sql`${update} RETURNING id`;
    },
  });

  const rename = Effect.fn("Assets.rename")(function* (
    request: typeof AssetRenameRequestSchema.Type,
  ) {
    const validated = yield* Schema.decodeEffect(AssetRenameRequestSchema)(
      request,
    );
    const row = yield* saveName(validated);
    if (Option.isNone(row))
      return yield* new AssetNotFound({ assetId: request.assetId });
    return yield* Effect.void;
  });

  const query = Effect.fn("Assets.query")(function* (
    request: typeof AssetListRequestSchema.Type,
  ) {
    const items = yield* list(request);
    const summary = yield* stats({ organizationId: request.organizationId });
    return { items, stats: summary };
  });

  return {
    list,
    query,
    stats,
    rename,
    readAsset: findAsset(false),
    lockAsset: findAsset(true),
  };
};
