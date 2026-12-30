import * as Docker from "@alchemy.run/docker";
import * as Test from "@alchemy.run/test/Core";
import { PgClient } from "@effect/sql-pg";
import * as Alchemy from "alchemy";
import { Effect, Layer, Redacted, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import type { TestProject } from "vitest/node";
import { postgres } from "../stacks/postgres";

const options = {
  stage: `test-${crypto.randomUUID()}`,
  providers: Layer.merge(Docker.providers(), Alchemy.RandomProvider()),
  state: Alchemy.localState(),
};
const database = Alchemy.Stack(
  "KrakStackSiteTests",
  options,
  Effect.gen(function* () {
    return { url: yield* postgres("site_test") };
  }),
);

// Vitest global setup owns a single stack across all test files and workers.
export default async function setup(project: TestProject) {
  const teardown = () => Test.run(Test.destroy(options, database), options);
  try {
    const { url } = await Test.run(Test.deploy(options, database), options);
    // Docker reports the published port before PostgreSQL accepts connections.
    await Effect.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`SELECT 1`;
      }).pipe(
        Effect.provide(PgClient.layer({ url, connectTimeout: "2 seconds" })),
        Effect.retry(Schedule.spaced("250 millis")),
        Effect.timeout("90 seconds"),
      ),
    );
    // Each registry service installs its own schema.
    project.config.env = {
      ...project.config.env,
      TEST_DATABASE_URL: Redacted.value(url),
    };
    return teardown;
  } catch (error) {
    await teardown();
    throw error;
  }
}
