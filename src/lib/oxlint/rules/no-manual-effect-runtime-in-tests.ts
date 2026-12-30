import type { Rule } from "@oxlint/plugins";
import { effectCall } from "../imports";

const runtimeMethods = new Set([
  "Effect.runPromise",
  "Effect.runSync",
  "Effect.runPromiseExit",
  "Effect.runSyncExit",
  "ManagedRuntime.make",
]);

export const noManualEffectRuntimeInTests: Rule = {
  createOnce: (context) => ({
    before: () =>
      /runPromise|runSync|ManagedRuntime|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const method = effectCall(context, node);
      if (method && runtimeMethods.has(method)) {
        context.report({
          node,
          message:
            "Use it.effect from @effect/vitest and provide test layers with Effect.provide.",
        });
      }
    },
  }),
};
