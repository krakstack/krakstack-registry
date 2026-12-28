import { icons } from "lucide";

await import("@krak-stack/registry");
await import("@krak-stack/registry/assets/client");
const { Assets } = await import("@krak-stack/registry/assets");
const { SqlCapabilities } = await import("@krak-stack/registry/sql");
const { runSqlMigrations } =
  await import("@krak-stack/registry/sql-migrations");

// Exercise the published entry points without credentials or a live database.
for (const [name, adapter] of Object.entries({
  layer: Assets.layer,
  layerS3: Assets.layerS3,
  capabilities: SqlCapabilities.make,
  runSqlMigrations,
})) {
  if (typeof adapter !== "function")
    throw new Error(`Missing registry export: ${name}`);
}
await import("@lucas-barake/effect-form-react");
await import("@krak-stack/registry/effect-form/react");

const renderers = await import("@krak-stack/registry/lucide-effect");
const missing = Object.keys(icons).filter(
  (name) => typeof Reflect.get(renderers, name) !== "function",
);

if (missing.length > 0) {
  throw new Error(`Missing Lucide icon exports: ${missing.join(", ")}`);
}
