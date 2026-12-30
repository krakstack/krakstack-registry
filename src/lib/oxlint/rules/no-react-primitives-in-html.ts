import type { Rule } from "@oxlint/plugins";
import { importsValues } from "../imports";

const reactPrimitives = [
  /(?:^|\/)components\/ui(?:\/|$)/,
  /^@(?:base-ui\/react|shadcn\/react)(?:\/|$)/,
  /^@radix-ui\/react-/,
  /^@krak-stack\/registry\/.+\/react(?:\/|$)/,
];

export const noReactPrimitivesInHtml: Rule = {
  createOnce: (context) => ({
    before: () =>
      /components\/ui|@base-ui|@shadcn|@radix-ui|@krak-stack|\\/.test(
        context.sourceCode.text,
      ),
    Program(program) {
      const imports = program.body.filter(
        (node) => node.type === "ImportDeclaration",
      );
      const htmlView =
        /(?:^|[/\\])(?:html|effect-ui)(?:[/\\]|\.tsx?$)/.test(
          context.filename.startsWith(context.cwd + "/")
            ? context.filename.slice(context.cwd.length + 1)
            : context.filename,
        ) ||
        imports.some((node) =>
          /^effect\/ui\/html(?:\/|$)/.test(node.source.value),
        );
      if (!htmlView) return;

      for (const node of imports) {
        if (
          importsValues(node) &&
          reactPrimitives.some((pattern) => pattern.test(node.source.value))
        ) {
          context.report({
            node: node.source,
            message:
              "Use EffectCN or a KrakStack /html primitive in Effect UI views.",
          });
        }
      }
    },
  }),
};
