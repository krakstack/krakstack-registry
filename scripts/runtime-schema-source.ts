import type { Codegen } from "effect";

export const runtimeSchemaSource = (
  module: Codegen.Module,
  aliases: ReadonlyMap<string, string> = new Map(),
) => {
  const { imports, declarations, names } = module.finalize();
  const fragments = declarations.flatMap(
    (declaration) => declaration.fragments,
  );
  // Effect emits explicit Codec<T> annotations for recursive schemas. Keep
  // their type aliases private, including aliases referenced by those types.
  const hasSuspension = fragments.some((fragment) =>
    fragment.includes(".suspend(():"),
  );
  // Chart schemas repeat long field descriptions across resources. Keep a
  // separate binding per repeated string so unused descriptions still shake out.
  const description = /"description": ("(?:[^"\\]|\\.)*")/g;
  const seen = new Set<string>();
  const shared = new Map<string, string>();
  const reserved = new Set(names.values());
  let next = 0;
  for (const fragment of fragments) {
    if (!fragment.startsWith("export const ")) continue;
    for (const [, text] of fragment.matchAll(description)) {
      if (text.length < 64 || shared.has(text)) continue;
      if (seen.has(text)) {
        while (reserved.has(`description${next}`)) next++;
        shared.set(text, `description${next++}`);
      }
      seen.add(text);
    }
  }
  // Wrap the entire initializer so bundlers can also drop nested fields and
  // annotations when a consumer doesn't import this schema.
  const exportSchema = (fragment: string) =>
    fragment
      .replace(description, (match, text: string) =>
        shared.has(text) ? `"description": ${shared.get(text)}` : match,
      )
      .replace(
        /^export const ([\w$]+)(.*?) = (.+)$/s,
        (_, name: string, annotation: string, initializer: string) =>
          `${aliases.has(name) ? "" : "export "}const ${name}${annotation} = /* @__PURE__ */ (() => ${initializer})()`,
      );
  return [
    ...imports,
    ...Array.from(shared, ([text, name]) => `const ${name} = ${text}`),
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
