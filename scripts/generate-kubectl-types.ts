import { Codegen, Effect, Schema } from "effect";
import { Yaml } from "effect/encoding";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import {
  generatedFiles,
  GenerationError,
  type GenerationOptions,
} from "./schema-codegen";

// kubectl's v1.35 reference is generated upstream from its Cobra command tree.
const revision = "6c86b2a747d46c2d036fae011b0c7402a2133196";
const directory = "content/en/docs/reference/kubectl/generated/";
const upstream = `https://raw.githubusercontent.com/kubernetes/website/${revision}/`;
const treeUrl = `https://api.github.com/repos/kubernetes/website/git/trees/${revision}?recursive=1`;
const ReferenceTree = Schema.Struct({
  truncated: Schema.Literal(false),
  tree: Schema.Array(
    Schema.Struct({ path: Schema.String, type: Schema.String }),
  ),
}).annotate({ identifier: "KubectlReferenceTree" });
const omittedFlags = new Map([
  ["Get", ["watch", "watch-only", "output-watch-events"]],
  ["Events", ["watch"]],
  ["Logs", ["follow"]],
  ["PortForward", ["address"]],
  ["Proxy", ["address", "port", "unix-socket", "disable-filter"]],
  ["CreateSecretGeneric", ["from-literal"]],
  [
    "CreateToken",
    [
      "output",
      "template",
      "allow-missing-template-keys",
      "show-managed-fields",
    ],
  ],
]);
const privateFlags = new Set(["help", "password", "docker-password", "token"]);
const connectionFlags = [
  "context",
  "kubeconfig",
  "namespace",
  "request-timeout",
];
const flagTypes = new Map([
  ["", "boolean"],
  ["duration", "string"],
  ["int", "number"],
  ["int32", "number"],
  ["string", "string"],
  ["strings", "readonly string[]"],
  ["stringToString", "readonly string[]"],
  ["tristate", "boolean"],
  // Cobra's reference uses custom metavars for these two flags.
  ["&lt;comma-separated 'key=value' pairs&gt;", "string"],
  ["--port", "boolean"],
]);
const Metadata = Schema.Struct({
  title: Schema.NonEmptyString,
  description: Schema.optionalKey(Schema.String),
  auto_generated: Schema.Literal(true),
}).annotate({ identifier: "KubectlCommandReference" });
const readMetadata = Schema.decodeUnknownSync(Metadata);
const flagHeader = /<td colspan="2">(?:-[\w?], )?--[\w-]+/g;
const flagRow =
  /<td colspan="2">(?:-[\w?], )?--([\w-]+)([^\r\n]*?)<\/td>\s*<\/tr>\s*<tr>\s*<td><\/td><td[^>]*><p>([\s\S]*?)<\/p>/g;

const binding = (path: string, markdown: string) => {
  const source = `${upstream}${path}`;
  const page = path.endsWith("/_index.md")
    ? path.split("/").at(-2)
    : path.split("/").at(-1)?.slice(0, -".md".length);
  if (!page) throw new Error("Missing command filename");
  const command = page.slice("kubectl_".length).split("_");
  const name = command
    .flatMap((word) => word.split("-"))
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join("");
  const frontmatter = /^---\r?\n([\s\S]+?)\r?\n---/.exec(markdown);
  if (!frontmatter) throw new Error("Missing command metadata");
  const yaml = Yaml.parse(frontmatter[1]);
  if (yaml._tag === "Failure") throw yaml.failure;
  const metadata = readMetadata(yaml.success);
  if (metadata.title !== `kubectl ${command.join(" ")}`)
    throw new Error(`Unexpected command: ${metadata.title}`);
  const sections = markdown.split(/^## \{\{% heading "parentoptions" %\}\}/m);
  const readFlags = (section: string) => {
    const flags = Array.from(
      section.matchAll(flagRow),
      ([, name, signature, description]) => ({
        name,
        type: signature.split("&nbsp;", 1)[0].split("[", 1)[0].trim(),
        description,
      }),
    );
    if (flags.length !== Array.from(section.matchAll(flagHeader)).length)
      throw new Error("Could not read all flags from the command reference");
    return flags;
  };
  const inherited = readFlags(sections[1] ?? "").filter(({ name }) =>
    connectionFlags.includes(name),
  );
  const local = readFlags(sections[0]);
  const options = new Map(
    [...inherited, ...local].map((flag) => [flag.name, flag]),
  );
  const flags = Array.from(options.values()).filter(
    (flag) =>
      !privateFlags.has(flag.name) &&
      !omittedFlags.get(name)?.includes(flag.name),
  );
  const synopsis = /^```\r?\n(kubectl[^\r\n]+)\r?\n```/m.exec(markdown)?.[1];
  const supportsCommandArgs = synopsis?.includes(" -- ") ?? false;
  const props =
    name === "PortForward"
      ? "KubectlPortForwardOptions"
      : name === "Proxy"
        ? "KubectlProxyOptions"
        : name === "CreateToken"
          ? "KubectlCreateTokenOptions"
          : name === "Exec"
            ? "KubectlExecOptions & Required<KubectlCommandArgs>"
            : supportsCommandArgs
              ? "KubectlExecOptions & KubectlCommandArgs"
              : "KubectlExecOptions";
  const run =
    name === "PortForward"
      ? "kubectlPortForward"
      : name === "Proxy"
        ? "kubectlProxy"
        : name === "CreateToken"
          ? "kubectlCreateToken"
          : "kubectlExec";
  return `
    export type ${name}Props = ${props} & {
      flags?: {
        ${flags
          .map(({ name, type, description }) => {
            const input = flagTypes.get(type);
            if (!input)
              throw new Error(`Unsupported flag type --${name}: ${type}`);
            const comment = description
              .replace(/<[^>]*>/g, "")
              .replace(/\s+/g, " ");
            return `${Codegen.docComment(comment)} ${JSON.stringify(name)}?: KubectlInput<${input}>;`;
          })
          .join("\n")}
      };
    };
    ${Codegen.docComment([metadata.description?.trim() || metadata.title, ...(synopsis ? ["", `Usage: \`${synopsis}\``] : []), `@see ${source}`])}
    export const ${name} = (id: string, props: ${name}Props) =>
      ${run}(id, ${JSON.stringify(command)}, ${JSON.stringify(flags.map(({ name }) => name))}, props);`;
};

export const generateKubectlTypes = Effect.fnUntraced(function* <E, R>(
  options: GenerationOptions<E, R>,
) {
  const files = yield* generatedFiles(options, "kubectl:types");
  const client = yield* HttpClient.HttpClient;
  const { tree } = yield* client
    .get(treeUrl)
    .pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(ReferenceTree)),
    );
  const commands = tree
    .filter(
      ({ type, path }) =>
        type === "blob" &&
        path.startsWith(`${directory}kubectl_`) &&
        path.endsWith(".md"),
    )
    .map(({ path }) => path)
    .sort();
  if (commands.length === 0)
    return yield* new GenerationError({
      message: "No kubectl command references found",
    });
  const wrappers = yield* Effect.forEach(
    commands,
    Effect.fnUntraced(function* (path) {
      const source = `${upstream}${path}`;
      const markdown = yield* client.get(source).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.text),
      );
      return yield* Effect.try({
        try: () => binding(path, markdown),
        catch: (cause) =>
          new GenerationError({ message: `${path}: ${String(cause)}` }),
      });
    }),
    { concurrency: 12 },
  );
  yield* files.write("src/lib/providers/kubectl/index.ts", [
    "// Generated by bun run kubectl:types. Do not edit.",
    'export { providers } from "alchemy/Command";',
    `import {
       kubectlCreateToken, kubectlExec, kubectlPortForward, kubectlProxy,
       type KubectlCommandArgs, type KubectlCreateTokenOptions, type KubectlExecOptions, type KubectlInput,
       type KubectlPortForwardOptions, type KubectlProxyOptions,
     } from "./command";`,
    ...wrappers,
  ]);
}, Effect.provide(FetchHttpClient.layer));
