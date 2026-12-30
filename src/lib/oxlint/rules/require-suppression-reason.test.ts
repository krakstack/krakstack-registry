import { tester } from "../test-utils";
import { requireSuppressionReason } from "./require-suppression-reason";

tester.run("require-suppression-reason", requireSuppressionReason, {
  valid: [
    "// oxlint-disable-next-line no-console -- CLI output\nconsole.log(1)",
    "// Invalid input is intentional.\n// @ts-expect-error\n// oxlint-disable-next-line no-console\nconsole.log(1)",
    "// @ts-expect-error: invalid fixture\nconst x: number = 'x'",
    "/* eslint-enable no-console */",
  ],
  invalid: [
    "// oxlint-disable-next-line no-console\nconsole.log(1)",
    "/* eslint-disable no-console */",
    "// @ts-expect-error\nconst x: number = 'x'",
    "// Unrelated.\n\n// @ts-ignore",
    "// oxlint-disable-next-line no-console --",
  ].map((code) => ({ code, errors: [/Explain/] })),
});
