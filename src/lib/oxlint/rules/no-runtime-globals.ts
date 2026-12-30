import type { Context, ESTree, Rule } from "@oxlint/plugins";

const reportRuntime = (
  context: Context,
  node: ESTree.Node,
  name: "Bun" | "process",
) =>
  context.report({
    node,
    message:
      name === "process"
        ? "Avoid global process. Use Effect Config or inject runtime capabilities."
        : "Avoid global Bun. Use Effect services and provide Bun layers at the entry point.",
  });

const checkRuntimeKey = (
  context: Context,
  key: ESTree.Node,
  computed: boolean,
) => {
  const name =
    key.type === "Literal"
      ? key.value
      : !computed && key.type === "Identifier"
        ? key.name
        : undefined;
  if (name === "Bun" || name === "process") reportRuntime(context, key, name);
};

export const noRuntimeGlobals: Rule = {
  createOnce: (context) => ({
    // Scope analysis is expensive. Include escaped identifiers in the fallback.
    before: () => /\b(?:process|Bun)\b|\\[ux]/.test(context.sourceCode.text),
    Program(program) {
      const scope = context.sourceCode.getScope(program);
      // Bun may be undeclared or explicitly configured as a global.
      for (const name of ["process", "Bun", "globalThis", "global"]) {
        const references =
          scope.set.get(name)?.references ??
          scope.through.filter((ref) => ref.identifier.name === name);
        for (const { identifier } of references) {
          if (name === "Bun" || name === "process") {
            reportRuntime(context, identifier, name);
            continue;
          }
          let object: ESTree.Node = identifier;
          let parent = object.parent;
          while (
            parent.type === "TSAsExpression" ||
            parent.type === "TSSatisfiesExpression" ||
            parent.type === "TSNonNullExpression" ||
            parent.type === "TSTypeAssertion"
          ) {
            object = parent;
            parent = parent.parent;
          }
          if (parent.type === "MemberExpression" && parent.object === object) {
            checkRuntimeKey(context, parent.property, parent.computed);
          }
          const pattern =
            parent.type === "VariableDeclarator" && parent.init === object
              ? parent.id
              : parent.type === "AssignmentExpression" &&
                  parent.right === object
                ? parent.left
                : undefined;
          if (pattern?.type === "ObjectPattern") {
            for (const property of pattern.properties) {
              if (property.type === "Property")
                checkRuntimeKey(context, property.key, property.computed);
            }
          }
        }
      }
    },
  }),
};
