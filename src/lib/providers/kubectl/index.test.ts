import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Alchemy from "alchemy";
import * as Command from "alchemy/Command";
import * as Output from "alchemy/Output";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Kubectl from "./index";

it("exports the complete pinned command reference, including nested commands", () => {
  const { providers, ...commands } = Kubectl;
  expect(providers).toBe(Command.providers);
  expect(Object.keys(commands)).toHaveLength(110);
  expect(commands.ConfigCurrentContext).toBeTypeOf("function");
  expect(commands.CreateSecretDockerRegistry).toBeTypeOf("function");
  expect(commands.SetImage).toBeTypeOf("function");
});

it.effect(
  "registers finite and dev resources and preserves argv and output dependencies",
  () =>
    Effect.gen(function* () {
      const { output } = yield* Alchemy.Stack(
        "KubectlTest",
        { providers: Kubectl.providers(), state: Alchemy.inMemoryState() },
        Effect.gen(function* () {
          const setup = yield* Command.Exec("Setup", { command: "fixture" });
          const wait = yield* Kubectl.Wait("WaitForWeb", {
            args: ["deployment/web"],
            after: setup.hash,
            memo: false,
            flags: {
              for: "condition=Available",
              kubeconfig: "/tmp/it's local/config",
              recursive: false,
            },
          });
          const forward = yield* Kubectl.PortForward("Tunnel", {
            target: Output.map(wait.hash, () => "service/web"),
            port: 8080,
            remotePort: "http",
            flags: { namespace: "default" },
          });
          const exec = yield* Kubectl.Exec("CheckVersion", {
            args: ["pod/web"],
            commandArgs: ["/bin/app", "--version"],
            flags: { container: "web" },
          });
          const proxy = yield* Kubectl.Proxy("ApiProxy", { port: 8081 });
          const config = yield* Kubectl.CreateConfigmap("Config", {
            args: ["app"],
            flags: { "from-literal": ["list=a,b", "name=app"] },
          });
          return { wait, forward, exec, proxy, config };
        }),
      ).pipe(
        Effect.provideService(Alchemy.Stage, "test"),
        Effect.provideService(Alchemy.AlchemyContext, {
          dotAlchemy: "tmp",
          dev: false,
          adopt: false,
        }),
        Effect.provide(NodeServices.layer),
        Effect.scoped,
      );
      expect(output.wait.Type).toBe("Command.Exec");
      expect(output.wait.FQN).toBe("WaitForWeb");
      expect(output.wait.Props.memo).toBe(false);
      const wait = yield* Output.evaluate(output.wait.Props.command, {
        Setup: { hash: { input: "ready" } },
      }).pipe(Effect.provide(Alchemy.inMemoryState()));
      expect(wait).toContain("'--recursive=false'");
      expect(wait).toContain("'--kubeconfig=/tmp/it'\\''s local/config'");
      expect(wait).toMatch(/ -- deployment\/web$/);

      expect(output.forward.Type).toBe("Command.Dev");
      expect(output.forward.FQN).toBe("Tunnel");
      expect(output.forward.Props.port).toBe(8080);
      const command = yield* Output.evaluate(output.forward.Props.command, {
        WaitForWeb: { hash: { input: undefined } },
      }).pipe(Effect.provide(Alchemy.inMemoryState()));
      expect(command).toBe(
        "exec kubectl port-forward '--address=127.0.0.1' '--namespace=default' -- service/web 8080:http",
      );
      const exec = yield* Output.evaluate(output.exec.Props.command, {}).pipe(
        Effect.provide(Alchemy.inMemoryState()),
      );
      expect(exec).toBe(
        "exec kubectl exec '--container=web' pod/web -- /bin/app --version",
      );
      expect(output.proxy.Type).toBe("Command.Dev");
      expect(output.proxy.Props.port).toBe(8081);
      const config = yield* Output.evaluate(
        output.config.Props.command,
        {},
      ).pipe(Effect.provide(Alchemy.inMemoryState()));
      expect(config).toContain(
        "'--from-literal=list=a,b' '--from-literal=name=app'",
      );
      expect(output.config.Props.memo).toEqual({ include: [], exclude: [] });
    }),
);

it("rejects invalid fixed local ports", () => {
  for (const port of [0, -1, 1.5, 65536]) {
    expect(() => Kubectl.Proxy("Proxy", { port })).toThrow();
    expect(() =>
      Kubectl.PortForward("Tunnel", { port, target: "pod/web" }),
    ).toThrow();
  }
});

it.effect(
  "keeps token output out of process logs and preserves the old file on failure",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped({
        prefix: "kubectl-token-",
      });
      const binary = path.join(directory, "kubectl");
      const outputFile = path.join(directory, "user's token");
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const { output } = yield* Alchemy.Stack(
        "TokenTest",
        { providers: Kubectl.providers(), state: Alchemy.inMemoryState() },
        Kubectl.CreateToken("Token", { args: ["service-account"], outputFile }),
      ).pipe(
        Effect.provideService(Alchemy.Stage, "test"),
        Effect.provideService(Alchemy.AlchemyContext, {
          dotAlchemy: "tmp",
          dev: false,
          adopt: false,
        }),
      );
      const command = yield* Output.evaluate(output.Props.command, {}).pipe(
        Effect.provide(Alchemy.inMemoryState()),
      );
      const run = (script: string) =>
        Effect.gen(function* () {
          yield* fs.writeFileString(binary, script, { mode: 0o700 });
          const child = yield* spawner.spawn(
            ChildProcess.make("/bin/sh", ["-c", command], {
              env: { PATH: `${directory}:/usr/bin:/bin` },
            }),
          );
          return yield* Effect.all(
            {
              exit: child.exitCode,
              logs: Stream.mkString(Stream.decodeText(child.all)),
            },
            { concurrency: "unbounded" },
          );
        }).pipe(Effect.scoped);
      expect(yield* run("#!/bin/sh\nprintf '%s\\n' fixture-token\n")).toEqual({
        exit: 0,
        logs: "",
      });
      expect(yield* fs.readFileString(outputFile)).toBe("fixture-token\n");
      expect((yield* fs.stat(outputFile)).mode & 0o777).toBe(0o600);
      expect(
        yield* run("#!/bin/sh\nprintf '%s\\n' incomplete-token\nexit 1\n"),
      ).toEqual({ exit: 1, logs: "" });
      expect(yield* fs.readFileString(outputFile)).toBe("fixture-token\n");
      expect((yield* fs.readDirectory(directory)).sort()).toEqual([
        "kubectl",
        "user's token",
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
