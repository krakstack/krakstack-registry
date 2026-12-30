import type { Rule } from "@oxlint/plugins";

export const preferSchemaJson: Rule = {
  createOnce: (context) => ({
    before: () => /JSON|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.name === "parse" &&
        callee.object.type === "Identifier" &&
        callee.object.name === "JSON" &&
        context.sourceCode.isGlobalReference(callee.object)
      ) {
        context.report({
          node,
          message:
            "Decode JSON with Schema.fromJsonString or HttpClientResponse.schemaBodyJson.",
        });
      }
    },
  }),
};
