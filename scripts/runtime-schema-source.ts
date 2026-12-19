import type { Codegen } from "effect";

export const runtimeSchemaSource = (
  module: Codegen.Module,
  aliases: ReadonlyMap<string, string> = new Map(),
) => {
  const { imports, declarations } = module.finalize();
  const fragments = declarations.flatMap(
    (declaration) => declaration.fragments,
  );
  // Effect emits explicit Codec<T> annotations for recursive schemas. Keep
  // their type aliases private, including aliases referenced by those types.
  const hasSuspension = fragments.some((fragment) =>
    fragment.includes(".suspend(():"),
  );
  const exportSchema = (fragment: string) =>
    fragment.replace(
      /^export const ([\w$]+)(?=[:\s])/,
      (declaration, name: string) =>
        aliases.has(name) ? `const ${name}` : declaration,
    );
  return [
    ...imports,
    ...fragments.flatMap((fragment) =>
      fragment.startsWith("export type ")
        ? hasSuspension
          ? [fragment.slice("export ".length)]
          : []
        : [exportSchema(fragment)],
    ),
    ...Array.from(
      aliases,
      ([name, local]) => `export { ${local} as ${name} };`,
    ),
  ].join("\n\n");
};
