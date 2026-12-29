import { Stage } from "alchemy";
import {
  ConfigProvider,
  Data,
  Effect,
  FileSystem,
  Schema,
  Stream,
} from "effect";
import { ChildProcess } from "effect/process";
import * as Base64 from "effect/encoding/Base64";

export class SopsError extends Data.TaggedError("SopsError")<{
  readonly path: string;
  readonly reason:
    | "FileNotFound"
    | "FileUnavailable"
    | "CommandNotFound"
    | "UnsupportedFormat"
    | "DecryptionFailed"
    | "InvalidDocument";
}> {
  override get message() {
    return `SOPS ${this.reason}: ${this.path}`;
  }
}

export type Source = string | ((context: { readonly stage: string }) => string);
type Format = "dotenv" | "yaml" | "ini" | "json";

/** Infer the structured input format from the filename. */
export const File = (source: Source) => load(source);

/** Decrypt a dotenv file into the stack's Effect configuration. */
export const DotEnv = (source: Source) => load(source, "dotenv");

/** Preserve nested YAML mappings and lists using SOPS's JSON output. */
export const Yaml = (source: Source) => load(source, "yaml");

export const Json = (source: Source) => load(source, "json");
export const Ini = (source: Source) => load(source, "ini");

/** Expose an arbitrary byte stream as one Base64 configuration value. */
export const Binary = (source: Source, key: string) => load(source, { key });

const inferFormat = (path: string): Format | undefined => {
  switch (path.slice(path.lastIndexOf(".")).toLowerCase()) {
    case ".env":
    case ".dotenv":
      return "dotenv";
    case ".yaml":
    case ".yml":
      return "yaml";
    case ".json":
      return "json";
    case ".ini":
      return "ini";
  }
};

const decodeMapping = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)).annotate({
    identifier: "SopsMapping",
  }),
);

const load = (source: Source, input?: Format | { readonly key: string }) =>
  ConfigProvider.layerAdd(
    Effect.gen(function* () {
      const path =
        typeof source === "string" ? source : source({ stage: yield* Stage });
      const selected = input ?? inferFormat(path);
      if (!selected)
        return yield* new SopsError({ path, reason: "UnsupportedFormat" });
      const format = typeof selected === "string" ? selected : "binary";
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
        [
          "decrypt",
          "--input-type",
          format,
          "--output-type",
          format === "binary" || format === "dotenv" ? format : "json",
          "--",
          path,
        ],
        { stderr: "ignore", stdin: "ignore" },
      ).pipe(
        Effect.mapError(({ reason }) =>
          reason._tag === "NotFound"
            ? new SopsError({ path, reason: "CommandNotFound" })
            : failed,
        ),
      );
      const bytes = yield* child.stdout.pipe(
        Stream.mkUint8Array,
        Effect.mapError(() => failed),
      );
      const status = yield* child.exitCode.pipe(Effect.mapError(() => failed));
      if (status !== 0) return yield* failed;
      if (typeof selected === "object") {
        return ConfigProvider.fromUnknown(
          { [selected.key]: Base64.encode(bytes) },
          {
            preserveEmptyStrings: true,
          },
        );
      }
      const contents = new TextDecoder().decode(bytes);
      if (format !== "dotenv") {
        const mapping = yield* decodeMapping(contents).pipe(
          Effect.mapError(
            () => new SopsError({ path, reason: "InvalidDocument" }),
          ),
        );
        return ConfigProvider.fromUnknown(mapping, {
          preserveEmptyStrings: true,
        });
      }
      return ConfigProvider.fromDotEnvContents(contents, {
        preserveEmptyStrings: true,
      });
    }).pipe(Effect.scoped),
    { asPrimary: true },
  );
