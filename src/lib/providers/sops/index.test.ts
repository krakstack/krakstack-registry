import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Alchemy from "alchemy";
import { Config, Effect, FileSystem, Layer, Redacted } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Sops from "./index";

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped();
  const path = `${directory}/test secrets.env`;
  yield* fs.writeFileString(path, "encrypted");
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const local = ChildProcessSpawner.make((command) =>
    spawner.spawn(ChildProcess.setEnv(command, { PATH: directory })),
  );
  const install = (script: string) =>
    fs.writeFileString(`${directory}/sops`, `#!/bin/sh\n${script}`, {
      mode: 0o700,
    });
  const run = (source: Parameters<typeof Sops.DotEnv>[0]) =>
    Alchemy.Stack(
      "SopsTest",
      {
        providers: Layer.empty,
        state: Alchemy.inMemoryState(),
        secrets: [Sops.DotEnv(source)],
      },
      Effect.gen(function* () {
        return {
          secret: yield* Config.Redacted("SOPS_TEST_SECRET"),
          path: yield* Config.String("PATH"),
        };
      }),
    ).pipe(
      Effect.provideService(Alchemy.Stage, "test"),
      Effect.provideService(Alchemy.AlchemyContext, {
        dotAlchemy: "tmp",
        dev: false,
        adopt: false,
      }),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, local),
    );
  return { directory, path, run, install };
});

it.effect(
  "selects the stage file, keeps values local and honors environment overrides",
  () =>
    Effect.gen(function* () {
      const { directory, run, install } = yield* fixture;
      yield* install(`
      test "$1" = decrypt && test "$5" = "$PATH/test secrets.env" || exit 2
      printf 'SOPS_TEST_SECRET="fixture value"\\nPATH=from-file\\n'
    `);
      const { output } = yield* run(
        ({ stage }) => `${directory}/${stage} secrets.env`,
      );
      expect(Redacted.value(output.secret)).toBe("fixture value");
      expect(output.path).toBe(process.env.PATH);
      expect(process.env.SOPS_TEST_SECRET).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("distinguishes a missing file from a missing executable", () =>
  Effect.gen(function* () {
    const { run, path } = yield* fixture;
    expect(yield* Effect.flip(run(`${path}.missing`))).toMatchObject({
      cause: { cause: { _tag: "SopsError", reason: "FileNotFound" } },
    });
    expect(yield* Effect.flip(run(path))).toMatchObject({
      cause: { cause: { _tag: "SopsError", reason: "CommandNotFound" } },
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("rejects partial output without exposing stdout or stderr", () =>
  Effect.gen(function* () {
    const { install, run, path } = yield* fixture;
    yield* install(
      "echo SOPS_TEST_SECRET=private-value\necho private-detail >&2\nexit 1",
    );
    const error = yield* Effect.flip(run(path));
    expect(error).toMatchObject({
      cause: { cause: { _tag: "SopsError", reason: "DecryptionFailed" } },
    });
    expect(String(error)).not.toContain("private-");
  }).pipe(Effect.provide(NodeServices.layer)),
);
