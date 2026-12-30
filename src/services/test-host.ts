import { Schema } from "effect";

// Test discovery runs before the database layers are provided.
export const testRuntime = {
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
  TEST_MYSQL_URL: process.env.TEST_MYSQL_URL,
  SERVICES_REQUIRE_DATABASES: process.env.SERVICES_REQUIRE_DATABASES,
};

const Host = Schema.Literals(["bun", "node"]).annotate({
  identifier: "ServiceTestHost",
});
export const host = Schema.decodeUnknownSync(Host)(
  process.versions.bun ? "bun" : process.release.name,
);
