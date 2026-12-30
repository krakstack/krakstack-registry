import type { ESTree, Rule } from "@oxlint/plugins";
// oxlint-disable-next-line krak-stack/no-runtime-imports -- Oxlint runs in Node and needs its built-in module list.
import { isBuiltin } from "node:module";

export const noRuntimeImports: Rule = {
  createOnce: (context) => {
    const check = (source: ESTree.Node | null | undefined) => {
      if (!source) return;
      const value =
        source.type === "Literal"
          ? source.value
          : source.type === "TemplateLiteral"
            ? source.quasis[0]?.value.cooked
            : null;
      if (typeof value !== "string") return;
      const dynamic =
        source.type === "TemplateLiteral" && source.expressions.length > 0;
      if (
        /^(?:node:|bun:)/.test(value) ||
        (!dynamic && (value === "bun" || isBuiltin(value)))
      ) {
        context.report({
          node: source,
          message:
            "Use Effect services such as FileSystem and Path. Isolate runtime imports in an adapter.",
        });
      }
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          context.sourceCode.isGlobalReference(node.callee)
        )
          check(node.arguments[0]);
      },
    };
  },
};
