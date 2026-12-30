import type { Rule } from "@oxlint/plugins";

export const preferEffectHttp: Rule = {
  createOnce: (context) => ({
    before: () => /fetch|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === "Identifier" &&
        callee.name === "fetch" &&
        context.sourceCode.isGlobalReference(callee)
      ) {
        context.report({
          node,
          message:
            "Use HttpClient with FetchHttpClient at the runtime boundary.",
        });
      }
    },
  }),
};
