import { icons } from "lucide";

await import("@krak-stack/registry");
const { default: preset } = await import("@krak-stack/registry/oxlint");
const { default: plugin } = await import("@krak-stack/registry/oxlint/plugin");
if (
  !preset.jsPlugins?.includes("@krak-stack/registry/oxlint/plugin") ||
  !preset.extends?.some((config) => config.options?.typeAware) ||
  !preset.rules?.["krak-stack/no-runtime-globals"] ||
  !plugin.rules["no-runtime-globals"] ||
  !plugin.rules["no-runtime-imports"]
) {
  throw new Error("Incomplete registry Oxlint preset or plugin");
}
await import("@krak-stack/registry/assets/client");
const { Assets } = await import("@krak-stack/registry/assets");
const { R2FileStorage } = await import("@krak-stack/registry/file-storage/r2");
const { S3FileStorage } = await import("@krak-stack/registry/file-storage/s3");
const { SqlCapabilities } = await import("@krak-stack/registry/sql");
const { runSqlMigrations } =
  await import("@krak-stack/registry/sql-migrations");

// Exercise the published entry points without credentials or a live database.
for (const [name, adapter] of Object.entries({
  layer: Assets.layer,
  R2FileStorage: R2FileStorage.layer,
  S3FileStorage: S3FileStorage.layer,
  layerWithCredentials: S3FileStorage.layerWithCredentials,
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
