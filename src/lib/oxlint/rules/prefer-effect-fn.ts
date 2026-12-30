import type { ESTree, Rule } from "@oxlint/plugins";
import { effectCall } from "../imports";

// Check reusable definitions, leaving inline callbacks and layer programs alone.
const factory = (name: ESTree.Node | null) =>
  name?.type === "Identifier" && /^make(?:[A-Z]|$)/.test(name.name);

const reusable = (fn: ESTree.Node) => {
  if (fn.type === "FunctionDeclaration") return !factory(fn.id);
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")
    return false;
  const parent = fn.parent;
  if (parent.type === "VariableDeclarator") return !factory(parent.id);
  if (parent.type === "PropertyDefinition") return !factory(parent.key);
  if (parent.type === "MethodDefinition")
    return parent.kind === "method" && !factory(parent.key);
  if (parent.type === "Property") {
    if (parent.kind !== "init" || factory(parent.key)) return false;
    // Match handlers, service constructors and similar options are callbacks.
    return parent.parent.parent?.type !== "CallExpression";
  }
  return false;
};

export const preferEffectFn: Rule = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      if (effectCall(context, node) !== "Effect.gen") return;
      let result = node;
      while (
        result.parent.type === "MemberExpression" &&
        !result.parent.computed &&
        result.parent.property.name === "pipe" &&
        result.parent.parent.type === "CallExpression"
      ) {
        const pipe = result.parent.parent;
        if (
          pipe.arguments.some(
            (arg) =>
              arg.type === "CallExpression" &&
              effectCall(context, arg) === "Effect.withSpan",
          )
        )
          return;
        result = pipe;
      }
      const parent = result.parent;
      const fn =
        parent.type === "ReturnStatement" &&
        parent.parent.type === "BlockStatement" &&
        parent.parent.body.length === 1
          ? parent.parent.parent
          : parent;
      if (fn && reusable(fn))
        context.report({
          node: node.callee,
          message:
            'Use Effect.fn("Service.operation") for a reusable generator. Reserve Effect.fnUntraced for documented hot paths or an existing span.',
        });
    },
  }),
};
