import type { SqlClient } from "effect/sql";
import type { AssetDialect } from "../sql.js";

// PostgreSQL text and SQLite already accept tagged checksums.
export default (sql: SqlClient.SqlClient, { name }: AssetDialect) =>
  name === "mysql"
    ? [
        sql`ALTER TABLE assets MODIFY checksum VARCHAR(96) NOT NULL`,
        sql`ALTER TABLE asset_processings MODIFY checksum VARCHAR(96) NOT NULL`,
      ]
    : [];
