import { describe, it } from "@effect/vitest";
import { RuleTester } from "oxlint/plugins-dev";

RuleTester.describe = describe;
RuleTester.it = it;
export const tester = new RuleTester({
  languageOptions: {
    parserOptions: { lang: "ts" },
    env: { builtin: true, browser: true, node: true },
  },
});
