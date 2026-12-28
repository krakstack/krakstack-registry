import type { SqlClient } from "effect/sql";
import type { AssetDialect } from "../sql.js";

export default (sql: SqlClient.SqlClient, { name }: AssetDialect) =>
  name === "pg"
    ? [sql`ALTER TABLE assets ALTER COLUMN byte_size TYPE BIGINT`]
    : name === "mysql"
      ? [
          sql`ALTER TABLE assets MODIFY byte_size BIGINT NOT NULL`,
          sql`ALTER TABLE asset_upload_intents MODIFY payload LONGTEXT NOT NULL`,
        ]
      : [];
