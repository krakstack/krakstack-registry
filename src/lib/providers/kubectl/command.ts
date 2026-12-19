import * as Command from "alchemy/Command";
import * as Output from "alchemy/Output";
import { Result, Schema } from "effect";
import { CommandLine } from "effect/process";

export type KubectlInput<T> = T | Output.Output<T>;
type Flag = string | boolean | number | readonly string[];
type Flags = Readonly<Record<string, KubectlInput<Flag> | undefined>>;

export interface KubectlExecOptions {
  /** Positional kubectl arguments, supplied individually. */
  args?: readonly KubectlInput<string>[];
  /** An output to wait for before running this command. */
  after?: Output.Output<unknown>;
  /** Alchemy's process timeout, separate from kubectl's own `--timeout`. */
  timeout?: Command.ExecProps["timeout"];
  /** Files to track, or `false` to run on every reconciliation. Defaults to tracking command props only. */
  memo?: Command.ExecProps["memo"];
}

export interface KubectlCommandArgs {
  /** Command and arguments passed after kubectl's `--` separator. */
  commandArgs?: readonly KubectlInput<string>[];
}

const isStringList = Schema.is(Schema.Array(Schema.String));
const positionalArg = Schema.decodeUnknownSync(
  Schema.String.check(Schema.isPattern(/^(?:[^-]|-$)/)),
);
const fixedPort = Schema.decodeUnknownSync(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })).annotate({
    identifier: "KubectlLocalPort",
  }),
);
const checkedPort = (port: KubectlInput<number>) =>
  Output.isOutput(port) ? Output.map(port, fixedPort) : fixedPort(port);
const shellLine = (args: readonly string[]) =>
  Result.getOrThrow(CommandLine.join(args));
const combine = <T>(
  values: readonly KubectlInput<T>[],
  render: (values: readonly T[]) => string,
): Output.Output<string> => {
  const inputs = values.map((value) =>
    Output.isOutput(value) ? value : Output.literal(value),
  );
  return Output.map(Output.all(...inputs), render);
};

const kubectl = (
  command: readonly string[],
  flags: Flags,
  flagNames: readonly string[],
  args: readonly KubectlInput<string>[],
  after?: Output.Output<unknown>,
  commandArgs?: readonly KubectlInput<string>[],
) => {
  const flagArgs = flagNames.flatMap((name) => {
    const value = flags[name];
    if (value === undefined) return [];
    // Upstream renders both pflag string slices and string arrays as
    // `strings`. Repeating the flag works for both and leaves CSV semantics
    // to kubectl; collapsing items into CSV corrupts string-array flags.
    const render = (value: Flag) =>
      (isStringList(value) ? value : [value]).map(
        (item) => `--${name}=${item}`,
      );
    return [Output.isOutput(value) ? Output.map(value, render) : render(value)];
  });
  // Alchemy's shell-free parser splits on whitespace. Quote each argument
  // after resolving outputs so even values containing shell syntax stay data.
  const operands =
    commandArgs === undefined
      ? ["--", ...args]
      : [
          ...args.map((arg) =>
            Output.isOutput(arg)
              ? Output.map(arg, positionalArg)
              : positionalArg(arg),
          ),
          "--",
          ...commandArgs,
        ];
  const invocation = combine<string | readonly string[]>(
    ["kubectl", ...command, ...flagArgs, ...operands],
    (args) => shellLine(args.flat()),
  );
  return after === undefined
    ? invocation
    : Output.map(Output.all(after, invocation), ([, command]) => command);
};

type ExecOptions = KubectlExecOptions & KubectlCommandArgs & { flags?: Flags };

const runExec = (
  id: string,
  command: readonly string[],
  flagNames: readonly string[],
  {
    args = [],
    flags = {},
    after,
    timeout = "5 minutes",
    commandArgs,
    memo = { include: [], exclude: [] },
  }: ExecOptions,
  render: (invocation: Output.Output<string>) => Output.Output<string>,
) =>
  Command.Exec(id, {
    command: render(
      kubectl(command, flags, flagNames, args, after, commandArgs),
    ),
    shell: true,
    memo,
    timeout,
  });

export const kubectlExec = (
  id: string,
  command: readonly string[],
  flagNames: readonly string[],
  options: ExecOptions,
) =>
  runExec(id, command, flagNames, options, (invocation) =>
    Output.map(invocation, (script) =>
      // kubectl diff exits 1 when there are differences and >1 on error.
      command[0] === "diff"
        ? `${script}\nstatus=$?\nif [ "$status" -eq 1 ]; then exit 0; fi\nexit "$status"`
        : `exec ${script}`,
    ),
  );

export interface KubectlCreateTokenOptions extends KubectlExecOptions {
  /** Write the token to this file with owner-only permissions. The parent directory must exist. */
  outputFile: KubectlInput<string>;
}

export const kubectlCreateToken = (
  id: string,
  command: readonly string[],
  flagNames: readonly string[],
  { outputFile, ...options }: KubectlCreateTokenOptions & { flags?: Flags },
) =>
  runExec(id, command, flagNames, options, (invocation) =>
    combine([invocation, outputFile], ([script, destination]) =>
      [
        `destination=${shellLine([destination])}`,
        'if [ -z "$destination" ] || [ -d "$destination" ]; then echo "A token output file is required" >&2; exit 1; fi',
        "umask 077",
        'temporary=$(mktemp -- "$destination.XXXXXX") || exit',
        `trap 'rm -f -- "$temporary"' EXIT`,
        "trap 'exit 1' HUP INT TERM",
        `${script} > "$temporary" || exit`,
        'if [ ! -s "$temporary" ]; then echo "kubectl did not return a token" >&2; exit 1; fi',
        'mv -f -- "$temporary" "$destination" || exit',
        "trap - EXIT",
      ].join("\n"),
    ),
  );

export interface KubectlProxyOptions {
  /** Fixed local TCP port (1–65535), used by Alchemy to detect readiness. */
  port: KubectlInput<number>;
  after?: Output.Output<unknown>;
}

export interface KubectlPortForwardOptions extends KubectlProxyOptions {
  target: KubectlInput<string>;
  /** Remote numeric or named port. Defaults to the local port. */
  remotePort?: KubectlInput<string | number>;
}

export const kubectlProxy = (
  id: string,
  command: readonly string[],
  flagNames: readonly string[],
  { port, flags = {}, after }: KubectlProxyOptions & { flags?: Flags },
) => {
  const localPort = checkedPort(port);
  return Command.Dev(id, {
    command: Output.map(
      kubectl(
        command,
        { ...flags, address: "127.0.0.1", port: localPort },
        ["address", "port", ...flagNames],
        [],
        after,
      ),
      (invocation) => `exec ${invocation}`,
    ),
    port: localPort,
    shell: true,
  });
};

export const kubectlPortForward = (
  id: string,
  command: readonly string[],
  flagNames: readonly string[],
  {
    target,
    port,
    remotePort = port,
    flags = {},
    after,
  }: KubectlPortForwardOptions & { flags?: Flags },
) => {
  const localPort = checkedPort(port);
  return Command.Dev(id, {
    command: Output.map(
      kubectl(
        [...command, "--address=127.0.0.1"],
        flags,
        flagNames,
        [
          target,
          combine<string | number>(
            [localPort, remotePort],
            ([local, remote]) => `${local}:${remote}`,
          ),
        ],
        after,
      ),
      (invocation) => `exec ${invocation}`,
    ),
    port: localPort,
    shell: true,
  });
};
