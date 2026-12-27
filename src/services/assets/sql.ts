import { Data, Effect } from "effect";
import type { SqlClient, Statement } from "effect/sql";
import { SqlCapabilities, type SqlOptions } from "../sql/index.js";

export class UnsupportedAssetDialect extends Data.TaggedError(
  "UnsupportedAssetDialect",
)<{
  dialect: Statement.Dialect;
}> {
  override get message() {
    return `Assets does not support the ${this.dialect} SQL dialect`;
  }
}

export type AssetSqlOptions = SqlOptions;
export const assetSql = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  options: SqlOptions = {},
) {
  const db = yield* SqlCapabilities.make(sql, options).pipe(
    Effect.mapError(({ dialect }) => new UnsupportedAssetDialect({ dialect })),
  );
  const mime = {
    sqlite: sql`substr(mime_type, 1, instr(mime_type || ';', ';') - 1)`,
    mysql: sql`substring_index(mime_type, ';', 1)`,
    pg: sql`split_part(mime_type, ';', 1)`,
  }[db.name];
  return { ...db, mime, timestamp: db.now };
});
export const assetDialect = assetSql;
export type AssetDialect = Effect.Success<ReturnType<typeof assetDialect>>;
