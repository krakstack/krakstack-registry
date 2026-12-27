import { Effect, Option, Schema } from "effect";
import {
  Migrator,
  SqlSchema,
  type SqlClient,
  type Statement,
} from "effect/sql";
import type { SqlCapabilities } from "./index.js";
import { MigrationLock, MigrationRecord } from "./schema.js";

export interface SqlMigration {
  readonly id: number;
  readonly name: string;
  readonly statements: readonly Statement.Statement<unknown>[];
}

/** Apply replayable DDL in order. MySQL commits DDL implicitly, so its
 * ledger entry must always be the last statement, even after a partial run. */
export const runSqlMigrations = Effect.fn("SqlMigrations.run")(function* (
  sql: SqlClient.SqlClient,
  db: SqlCapabilities,
  ledger: string,
  migrations: readonly SqlMigration[],
) {
  const table = sql(ledger);
  const mysql = db.name === "mysql";
  let previous = 0;
  for (const { id, name } of migrations) {
    if (id <= previous || !Schema.is(Schema.Int)(id) || !name)
      return yield* new Migrator.MigrationError({
        kind: id === previous ? "Duplicates" : "BadState",
        message: `Expected named migrations in ascending order in ${ledger} at ${id}`,
      });
    previous = id;
  }
  const history = SqlSchema.findAll({
    Request: Schema.Void,
    Result: MigrationRecord,
    execute: () =>
      sql`SELECT migration_id AS id,name FROM ${table} ORDER BY migration_id`,
  });
  const run = Effect.gen(function* () {
    if (db.name === "pg")
      yield* sql`SELECT pg_advisory_xact_lock(hashtextextended(${ledger}, 0))`;
    yield* sql`CREATE TABLE IF NOT EXISTS ${table} (
      migration_id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )`;
    if (db.name === "sqlite" && !db.batchOnly)
      yield* sql`UPDATE ${table} SET name=name WHERE 1=0`;
    const completed: Array<readonly [number, string]> = [];
    // One ledger snapshot under the migration lock, even for a long history.
    const rows = yield* history().pipe(
      Effect.catchTag("SchemaError", (cause) =>
        Effect.fail(
          new Migrator.MigrationError({
            kind: "BadState",
            message: `Invalid migration record in ${ledger}`,
            cause,
          }),
        ),
      ),
    );
    const applied = new Map(rows.map(({ id, name }) => [id, name]));
    const latest = rows.at(-1)?.id ?? 0;
    // IDs are strictly increasing, so all existing steps precede new DDL.
    for (const { id, name, statements } of migrations) {
      if (id <= latest) {
        const original = applied.get(id);
        if (original !== name)
          return yield* new Migrator.MigrationError({
            kind: "BadState",
            message:
              original === undefined
                ? `Cannot apply migration ${id} in ${ledger} after ${latest}`
                : `Migration ${id} in ${ledger} was previously named ${original}`,
          });
        continue;
      }
      // Batch-only drivers cannot hold a lock across the preflight reads.
      // A changed ledger must abort the atomic batch, including its DDL.
      const record = db.batchOnly
        ? sql`INSERT INTO ${table}(migration_id,name) VALUES (${id},
            CASE WHEN EXISTS (SELECT 1 FROM ${table} WHERE migration_id >= ${id})
              THEN NULL ELSE ${name} END)`
        : sql`INSERT INTO ${table}(migration_id,name) VALUES (${id},${name})`;
      if (mysql) {
        for (const statement of statements) yield* statement;
        yield* record;
      } else yield* sql.batch([...statements, record]);
      completed.push([id, name]);
    }
    return completed;
  });
  if (!mysql) return yield* db.batchOnly ? run : sql.withTransaction(run);
  // MySQL advisory locks survive implicit DDL commits. Pin all statements to
  // one reserved connection without starting a transaction or borrowing twice.
  if (Option.isSome(yield* Effect.serviceOption(sql.transactionService)))
    return yield* new Migrator.MigrationError({
      kind: "BadState",
      message: "Run MySQL migrations outside transactions",
    });
  const lock = sql`SHA2(CONCAT(DATABASE(), ':', ${ledger}), 256)`;
  const acquire = SqlSchema.findOne({
    Request: Schema.Void,
    Result: MigrationLock,
    execute: () => sql`SELECT GET_LOCK(${lock}, 10) AS acquired`,
  });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const connection = yield* sql.reserve;
      return yield* Effect.acquireUseRelease(
        acquire(),
        ({ acquired }) =>
          acquired === 1
            ? run
            : Effect.fail(
                new Migrator.MigrationError({
                  kind: "Locked",
                  message: `Could not lock ${ledger}`,
                }),
              ),
        ({ acquired }) =>
          acquired === 1
            ? sql`SELECT RELEASE_LOCK(${lock})`.pipe(Effect.orDie)
            : Effect.void,
      ).pipe(Effect.provideService(sql.transactionService, [connection, 0]));
    }),
  );
});
