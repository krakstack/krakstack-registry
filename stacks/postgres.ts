import * as Docker from "@alchemy.run/docker";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import { Effect, Redacted } from "effect";

export const postgres = Effect.fn(function* (name: string) {
  const password = yield* Alchemy.makeRandom("PostgresPassword");
  const image = yield* Docker.RemoteImage("PostgresImage", {
    name: "postgres",
    tag: "18-alpine",
    alwaysPull: false,
  });
  const db = yield* Docker.Container("Postgres", {
    image,
    environment: {
      POSTGRES_DB: name,
      POSTGRES_USER: "krakstack",
      POSTGRES_PASSWORD: password,
    },
    sharedMemorySize: "256m",
    // An empty host port lets Docker assign a free loopback port for tests.
    ports: [{ external: "127.0.0.1:", internal: 5432 }],
    tmpfs: [{ path: "/var/lib/postgresql", size: "512m" }],
    healthcheck: {
      cmd: `pg_isready -h 127.0.0.1 -U krakstack -d ${name}`,
      interval: "5 seconds",
      timeout: "5 seconds",
      retries: 10,
    },
    start: true,
  });
  return Output.map(Output.all(password, db.ports), ([value, ports]) =>
    Redacted.make(
      `postgresql://krakstack:${Redacted.value(value)}@127.0.0.1:${ports["5432/tcp"]}/${name}`,
    ),
  );
});
