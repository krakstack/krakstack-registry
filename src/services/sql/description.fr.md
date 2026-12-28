## Description

> **Avez-vous besoin de ces adaptateurs ?** Si votre application cible un seul moteur de base de données, vous pouvez utiliser directement `SqlClient` d’Effect. Choisissez ces utilitaires si le même service doit fonctionner avec plusieurs moteurs parmi PostgreSQL, MySQL et SQLite.

Fournissez une couche Effect `SqlClient` au démarrage. Choisissez `@effect/sql-pg` pour PostgreSQL, `@effect/sql-mysql2` pour MySQL ou un pilote SQLite adapté à votre environnement. Les utilitaires partagent le pool de connexions et le contexte transactionnel de vos requêtes.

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

Exécutez `migrate` avant de servir les requêtes. Réservez un registre par service. Ajoutez des identifiants croissants et conservez les noms et instructions déjà appliqués. MySQL peut valider une modification du schéma avant l’échec d’une instruction suivante. Chaque instruction doit donc pouvoir être rejouée. Exécutez les migrations MySQL hors transaction et autorisez `GET_LOCK` et `RELEASE_LOCK`.

## Choisir le mode transactionnel

Les transactions interactives sont activées par défaut. Pour une liaison comme D1, fournissez `D1Client.layer({ db: env.DB })` depuis `@effect/sql-d1` et utilisez `SqlCapabilities.make(sql, { sqliteTransactions: "atomic-batch" })`. Réservez ce mode aux pilotes garantissant l’atomicité des lots. Il ne permet pas de simuler une transaction interactive.

Utilisez `db.batch` pour les écritures atomiques, `db.now` pour l’horodatage et `db.date`, `db.boolean` ou `db.json(schema)` pour décoder les résultats. Réservez `db.insertOnce` à une seule ligne lorsque chaque conflit d’unicité signale une répétition. Gérez les filtres par organisation et les autorisations dans votre service.
