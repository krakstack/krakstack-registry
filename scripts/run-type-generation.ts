import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { runCommand } from "./generation-command";
import type { GenerationOptions } from "./schema-codegen";

export const runTypeGeneration = <E>(
  name: string,
  generate: (
    options: GenerationOptions<
      Effect.Error<ReturnType<typeof runCommand>>,
      Effect.Services<ReturnType<typeof runCommand>>
    >,
  ) => Effect.Effect<void, E, NodeServices.NodeServices>,
) => {
  const command = Command.make(
    name,
    {
      check: Flag.Boolean("check").pipe(
        Flag.withDescription("Check for drift without writing files."),
        Flag.withDefault(false),
      ),
    },
    ({ check }) =>
      generate({
        check,
        format: (path, source) =>
          runCommand(["bun", "fmt", `--stdin-filepath=${path}`], source),
      }),
  );
  NodeRuntime.runMain(
    Command.run(command, { version: "0.0.0" }).pipe(
      Effect.provide(NodeServices.layer),
    ),
  );
};
