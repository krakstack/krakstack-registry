import { Stage } from "alchemy";
import { ConfigProvider, Data, Effect, FileSystem, Stream } from "effect";
import { ChildProcess } from "effect/process";

export class SopsError extends Data.TaggedError("SopsError")<{
  readonly path: string;
  readonly reason:
    "FileNotFound" | "FileUnavailable" | "CommandNotFound" | "DecryptionFailed";
}> {
  override get message() {
    return `SOPS ${this.reason}: ${this.path}`;
  }
}

/** Decrypt an encrypted dotenv file into the stack's Effect configuration. */
export const DotEnv = (
  source: string | ((context: { readonly stage: string }) => string),
) =>
  ConfigProvider.layerAdd(
    Effect.gen(function* () {
      const path =
        typeof source === "string" ? source : source({ stage: yield* Stage });
      const fs = yield* FileSystem.FileSystem;
      yield* fs.access(path, { readable: true }).pipe(
        Effect.mapError(
          ({ reason }) =>
            new SopsError({
              path,
              reason:
                reason._tag === "NotFound" ? "FileNotFound" : "FileUnavailable",
            }),
        ),
      );

      // Discard diagnostics: SOPS may quote input in a parse error.
      const failed = new SopsError({ path, reason: "DecryptionFailed" });
      const child = yield* ChildProcess.make(
        "sops",
        ["decrypt", "--output-type", "dotenv", "--", path],
        { stderr: "ignore", stdin: "ignore" },
      ).pipe(
        Effect.mapError(({ reason }) =>
          reason._tag === "NotFound"
            ? new SopsError({ path, reason: "CommandNotFound" })
            : failed,
        ),
      );
      const contents = yield* child.stdout.pipe(
        Stream.decodeText,
        Stream.mkString,
        Effect.mapError(() => failed),
      );
      const status = yield* child.exitCode.pipe(Effect.mapError(() => failed));
      if (status !== 0) return yield* failed;
      return ConfigProvider.fromDotEnvContents(contents, {
        preserveEmptyStrings: true,
      });
    }).pipe(Effect.scoped),
    { asPrimary: true },
  );
