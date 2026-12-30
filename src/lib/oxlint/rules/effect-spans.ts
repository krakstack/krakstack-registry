import type { ESTree, Rule } from "@oxlint/plugins";
import { effectCall } from "../imports";

const unnamed = (arg: ESTree.Node | undefined) =>
  !arg ||
  arg.type === "FunctionExpression" ||
  arg.type === "ArrowFunctionExpression" ||
  arg.type === "ObjectExpression";

const staticName = (arg: ESTree.Node | undefined) => {
  if (arg?.type === "Literal" && typeof arg.value === "string")
    return arg.value;
  if (arg?.type === "TemplateLiteral" && !arg.expressions.length)
    return arg.quasis[0]?.value.cooked;
};

export const requireNamedEffectFn: Rule = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      if (effectCall(context, node) !== "Effect.fn") return;
      const first = node.arguments[0];
      if (unnamed(first) || staticName(first)?.trim() === "")
        context.report({
          node,
          message:
            'Give this operation a span name with Effect.fn("Service.operation")(…).',
        });
    },
  }),
};

export const noDynamicSpanNames: Rule = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const [first, second] = node.arguments;
      const method = effectCall(context, node);
      switch (method) {
        case "Effect.fn":
          if (unnamed(first) || staticName(first) !== undefined) return;
          break;
        case "Effect.withSpan":
        case "Effect.withSpanScoped":
          // These dual APIs take (effect, name, options?) or (name, options?).
          if (staticName(second)?.trim()) return;
          break;
        case "Effect.makeSpan":
        case "Effect.makeSpanScoped":
        case "Effect.useSpan":
          break;
        default:
          return;
      }
      if (!staticName(first)?.trim())
        context.report({
          node,
          message: `Use a non-empty literal span name for ${method}. Put request-specific values in safe span attributes.`,
        });
    },
  }),
};
