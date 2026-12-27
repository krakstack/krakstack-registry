import { icons } from "lucide";

await import("@krak-stack/registry");
await import("@krak-stack/registry/assets/client");
const { Assets } = await import("@krak-stack/registry/assets");
const bound = await import("@krak-stack/registry/assets/bound");
const { FileStorage } = await import("@krak-stack/registry/file-storage");
const { layerR2 } = await import("@krak-stack/registry/file-storage/r2");
const { layerS3 } = await import("@krak-stack/registry/file-storage/s3");
const { FileTransfers } = await import("@krak-stack/registry/file-transfers");
const { SqlCapabilities } = await import("@krak-stack/registry/sql");
const { runSqlMigrations } =
  await import("@krak-stack/registry/sql-migrations");

// Exercise the published entry points without credentials or a live database.
if (Assets.layerWithStorage !== bound.Assets.layerWithStorage) {
  throw new Error(
    "Assets entry points must share the same storage implementation",
  );
}
for (const [name, adapter] of Object.entries({
  layerBinding: FileStorage.layerBinding,
  layerFileSystem: FileStorage.layerFileSystem,
  layerR2,
  layerS3,
  transfers: FileTransfers.layer,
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
