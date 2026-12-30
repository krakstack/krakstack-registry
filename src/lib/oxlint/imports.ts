import type { Context, ESTree, Scope } from "@oxlint/plugins";

// Resolve the actual binding so aliases work and local names don't trigger rules.
export const importBinding = (
  scope: Scope,
  name: string,
): ESTree.Node | undefined => {
  const binding = scope.set.get(name);
  if (!binding)
    return scope.upper ? importBinding(scope.upper, name) : undefined;
  return binding.defs[0]?.node;
};

// Normalize Effect.runSync, E.runSync and an aliased import from effect/Effect.
export const effectCall = (context: Context, node: ESTree.CallExpression) => {
  const { callee } = node;
  const member =
    callee.type === "MemberExpression" && !callee.computed ? callee : undefined;
  const target = member?.object ?? callee;
  if (target.type !== "Identifier") return;
  const specifier = importBinding(
    context.sourceCode.getScope(node),
    target.name,
  );
  if (specifier?.parent?.type !== "ImportDeclaration") return;
  const source = specifier.parent.source.value;
  const module = source.match(/^effect\/(\w+)$/)?.[1];
  if (specifier.type === "ImportNamespaceSpecifier" && module && member)
    return `${module}.${member.property.name}`;
  if (
    specifier.type !== "ImportSpecifier" ||
    specifier.imported.type !== "Identifier"
  )
    return;
  const imported = specifier.imported.name;
  if (source === "effect" && member)
    return `${imported}.${member.property.name}`;
  if (module && !member) return `${module}.${imported}`;
};

export const importsValues = (node: ESTree.ImportDeclaration) =>
  node.importKind !== "type" &&
  node.specifiers.some(
    (specifier) =>
      specifier.type !== "ImportSpecifier" || specifier.importKind !== "type",
  );
