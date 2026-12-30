import { tester } from "../test-utils";
import { noDynamicSpanNames, requireNamedEffectFn } from "./effect-spans";

const effect = `import { Effect as E } from "effect";`;
const direct = `import { fn as operation, withSpan as trace } from "effect/Effect";`;
const namespace = `import * as E from "effect/Effect";`;

tester.run("require-named-effect-fn", requireNamedEffectFn, {
  valid: [
    `${effect} E.fn("Users.read")(function* () {})`,
    `${direct} operation("Users.read", { attributes })(body)`,
    `${namespace} E.fnUntraced(function* () {})`,
    `${effect} const f = (E) => E.fn(body)`,
    `import { Effect } from "other"; Effect.fn(function* () {})`,
  ],
  invalid: [
    `${effect} E.fn(function* () {})`,
    `${direct} operation(() => task)`,
    `${namespace} E.fn({ captureStackTrace: false })(body)`,
    `${effect} E.fn("   ")(body)`,
    `${namespace} E.fn(\`\`)(body)`,
  ].map((code) => ({ code, errors: [/Give this operation a span name/] })),
});

tester.run("no-dynamic-span-names", noDynamicSpanNames, {
  valid: [
    `${direct} operation("Users.read")(body)`,
    `${effect} E.fn(function* () {})`,
    `${namespace} E.withSpan(task, "Users.read", options)`,
    `${effect} task.pipe(E.withSpan("Users.read", { attributes: { id } }))`,
    `${effect} E.makeSpan(\`Users.read\`)`,
    `${effect} E.useSpan("Users.read", handle)`,
    `${effect} const f = (E) => E.withSpan(id)`,
    `import { withSpan } from "other"; withSpan(id)`,
  ],
  invalid: [
    `${effect} E.fn(\`Users.\${id}\`)(body)`,
    `${namespace} E.makeSpan("Users." + id)`,
    `${effect} E.useSpan(request.path, handle)`,
    `${effect} E.makeSpanScoped("")`,
    `${direct} trace(task, \`Users.\${id}\`, options)`,
    `${effect} E.withSpanScoped(task, name)`,
    `${effect} task.pipe(E.withSpan(getName(), options))`,
  ].map((code) => ({ code, errors: [/literal span name/] })),
});
