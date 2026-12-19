import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { GenerationError } from "./schema-codegen";

export const runCommand = Effect.fnUntraced(function* (
  [command, ...args]: readonly [string, ...string[]],
  stdin?: string,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(command, args, {
      stdin:
        stdin === undefined ? "ignore" : Stream.encodeText(Stream.make(stdin)),
    }),
  );
  const collect = (stream: typeof child.stdout) =>
    Stream.decodeText(stream).pipe(
      Stream.runFold(
        () => "",
        (a, b) => a + b,
      ),
    );
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [collect(child.stdout), collect(child.stderr), child.exitCode],
    { concurrency: "unbounded" },
  );
  if (exitCode !== 0)
    return yield* new GenerationError({
      message: `${[command, ...args].join(" ")} failed (exit ${exitCode}):\n${stderr}`,
    });
  return stdout;
}, Effect.scoped);
