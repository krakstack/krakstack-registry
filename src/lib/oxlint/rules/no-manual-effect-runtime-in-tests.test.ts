import { tester } from "../test-utils";
import { noManualEffectRuntimeInTests } from "./no-manual-effect-runtime-in-tests";

tester.run("no-manual-effect-runtime-in-tests", noManualEffectRuntimeInTests, {
  valid: [
    'import { Effect } from "effect"; it.effect("ok", () => Effect.void)',
    'import { Effect } from "effect"; const run = (Effect) => Effect.runSync(task)',
    'import { Layer } from "effect"; Layer.make(test)',
    'import { runPromise } from "effect/Effect"; const run = (runPromise) => runPromise(task)',
    'import { runSync } from "other"; runSync(task)',
  ],
  invalid: [
    'import { Effect } from "effect"; Effect.runPromise(task)',
    'import * as E from "effect/Effect"; E.runSync(task)',
    'import { ManagedRuntime as R } from "effect"; R.make(layer)',
    'import { runPromise } from "effect/Effect"; runPromise(task)',
    'import { runSync as execute } from "effect/Effect"; execute(task)',
    'import { make as runtime } from "effect/ManagedRuntime"; runtime(layer)',
  ].map((code) => ({ code, errors: [/it\.effect/] })),
});
