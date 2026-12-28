## Description

> **Do you need these adapters?** If your app targets one database engine, you can use Effect’s `SqlClient` directly. Choose these helpers when the same service needs to run on more than one of PostgreSQL, MySQL and SQLite.

Provide an Effect `SqlClient` layer at startup. Choose `@effect/sql-pg` for PostgreSQL, `@effect/sql-mysql2` for MySQL, or a SQLite driver for your runtime. The helpers use the same connection pool and transaction context as your queries.

```ts
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { SqlCapabilities } from "@krak-stack/registry/sql";
import { runSqlMigrations } from "@krak-stack/registry/sql-migrations";

const migrate = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const db = yield* SqlCapabilities.make(sql);
  return yield* runSqlMigrations(sql, db, "report_migrations", [{
    id: 1,
    name: "reports",
    statements: [sql`CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY)`],
  }]);
});
```

Run `migrate` before serving requests. Keep one ledger per service. Append increasing IDs and preserve applied names and statements. MySQL can commit DDL before a later statement fails, so every statement must tolerate replay. Run MySQL migrations outside transactions and allow `GET_LOCK` and `RELEASE_LOCK`.

## Choose transaction support

Interactive transactions are the default. For a binding such as D1, supply `D1Client.layer({ db: env.DB })` from `@effect/sql-d1` and use `SqlCapabilities.make(sql, { sqliteTransactions: "atomic-batch" })`. Select this mode only when the driver guarantees an atomic batch. It cannot emulate interactive reads and writes.

Use `db.batch` for atomic statements, `db.now` for a timestamp, and `db.date`, `db.boolean` or `db.json(schema)` for result decoding. Use `db.insertOnce` only for a single row when every unique conflict means a replay. Keep tenant predicates and authorization in your service.
