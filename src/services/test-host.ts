import { Schema } from "effect";

const Host = Schema.Literals(["bun", "node"]).annotate({
  identifier: "ServiceTestHost",
});
export const host = Schema.decodeUnknownSync(Host)(
  process.versions.bun ? "bun" : process.release.name,
);
