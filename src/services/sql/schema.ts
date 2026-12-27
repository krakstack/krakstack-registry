import { Schema } from "effect";

export const MigrationRecord = Schema.Struct({
  id: Schema.Int,
  name: Schema.NonEmptyString,
}).annotate({
  identifier: "SqlMigrationRecord",
});
export const MigrationLock = Schema.Struct({
  acquired: Schema.NullOr(Schema.Int),
}).annotate({ identifier: "SqlMigrationLock" });
