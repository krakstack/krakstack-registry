import type { Rule } from "@oxlint/plugins";
import { effectCall } from "../imports";

const secret =
  /(?:^|[_.-])(?:password|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|secret[_-]?key)$/i;

export const preferRedactedConfig: Rule = {
  createOnce: (context) => ({
    before: () => /Config|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const key = node.arguments[0];
      if (
        key?.type !== "Literal" ||
        typeof key.value !== "string" ||
        !secret.test(key.value)
      )
        return;
      const method = effectCall(context, node);
      if (method === "Config.String" || method === "Config.NonEmptyString") {
        context.report({
          node,
          message: `Use Config.Redacted("${key.value}") to keep secrets out of logs.`,
        });
      }
    },
  }),
};
