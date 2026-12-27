import type { SqlClient } from "effect/sql";
import type { AssetDialect } from "../sql.js";

export default (
  sql: SqlClient.SqlClient,
  { name, timestamp, expiryClock }: AssetDialect,
) => {
  // Case-sensitive identifiers are essential for tenant and actor boundaries.
  const table =
    name === "mysql"
      ? sql`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`
      : sql``;
  const content = name === "mysql" ? sql`LONGTEXT` : sql`TEXT`;
  // PostgreSQL already has the original tables from the published migrations.
  return [
    ...(name === "pg"
      ? []
      : [
          sql`CREATE TABLE IF NOT EXISTS assets (
        id VARCHAR(36) PRIMARY KEY NOT NULL, organization_id VARCHAR(255) NOT NULL,
        object_key VARCHAR(700) UNIQUE NOT NULL, name TEXT NOT NULL, mime_type VARCHAR(255) NOT NULL,
        byte_size INTEGER NOT NULL, checksum VARCHAR(64) NOT NULL, metadata TEXT DEFAULT ('{}') NOT NULL,
        created_by TEXT NOT NULL, created_at VARCHAR(32) DEFAULT (${timestamp}) NOT NULL,
        updated_at VARCHAR(32) NOT NULL
        ${name === "mysql" ? sql`, INDEX assets_organization_id_idx (organization_id, updated_at, id)` : sql``}
      ) ${table}`,
          sql`CREATE TABLE IF NOT EXISTS asset_upload_intents (
        upload_token VARCHAR(36) PRIMARY KEY NOT NULL, organization_id VARCHAR(255) NOT NULL, actor_id TEXT NOT NULL,
        payload TEXT NOT NULL, malware_required INTEGER NOT NULL,
        phase VARCHAR(32) DEFAULT 'verifying' NOT NULL CHECK (phase IN ('verifying','scanning-malware')),
        expires_at BIGINT DEFAULT (${expiryClock} + 86400) NOT NULL
        ${name === "mysql" ? sql`, INDEX asset_upload_intents_expiry (expires_at)` : sql``}
      ) ${table}`,
          sql`CREATE TABLE IF NOT EXISTS asset_upload_publications (
        organization_id VARCHAR(255) NOT NULL, upload_token VARCHAR(36) NOT NULL, execution_id TEXT NOT NULL,
        asset_id VARCHAR(36) NOT NULL, PRIMARY KEY (organization_id, upload_token)
      ) ${table}`,
          sql`CREATE TABLE IF NOT EXISTS asset_processings (
        id VARCHAR(36) PRIMARY KEY NOT NULL, asset_id VARCHAR(36) NOT NULL,
        checksum VARCHAR(64) NOT NULL, mime_type VARCHAR(255) NOT NULL, processor_version INTEGER NOT NULL,
        status VARCHAR(32) DEFAULT 'pending' NOT NULL CHECK (status IN ('pending','running','completed','failed')),
        content ${content}, content_byte_size INTEGER, truncated INTEGER, failure TEXT,
        started_at VARCHAR(32), completed_at VARCHAR(32), created_at VARCHAR(32) DEFAULT (${timestamp}) NOT NULL,
        UNIQUE(asset_id, checksum, mime_type, processor_version),
        FOREIGN KEY(asset_id) REFERENCES assets(id) ON DELETE CASCADE
      ) ${table}`,
          sql`CREATE TABLE IF NOT EXISTS asset_chunks (
        id VARCHAR(36) PRIMARY KEY NOT NULL, processing_id VARCHAR(36) NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0), content ${content} NOT NULL, heading_path TEXT NOT NULL,
        byte_start INTEGER NOT NULL, byte_end INTEGER NOT NULL, first_page INTEGER, last_page INTEGER,
        CHECK (byte_start >= 0 AND byte_end >= byte_start), UNIQUE(processing_id, ordinal),
        FOREIGN KEY(processing_id) REFERENCES asset_processings(id) ON DELETE CASCADE
      ) ${table}`,
          ...(name === "mysql"
            ? []
            : [
                sql`CREATE INDEX IF NOT EXISTS assets_organization_id_idx ON assets (organization_id, updated_at, id)`,
                sql`CREATE INDEX IF NOT EXISTS asset_upload_intents_expiry ON asset_upload_intents (expires_at)`,
              ]),
        ]),
    sql`CREATE TABLE IF NOT EXISTS asset_transfers (
      token VARCHAR(36) PRIMARY KEY NOT NULL, method TEXT NOT NULL, object_key TEXT NOT NULL,
      mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, checksum TEXT NOT NULL,
      expires_at BIGINT NOT NULL ${name === "mysql" ? sql`, INDEX asset_transfers_expiry (expires_at)` : sql``}
    ) ${table}`,
    ...(name === "mysql"
      ? []
      : [
          sql`CREATE INDEX IF NOT EXISTS asset_transfers_expiry ON asset_transfers (expires_at)`,
        ]),
  ];
};
