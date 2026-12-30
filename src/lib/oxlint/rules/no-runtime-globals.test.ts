import { tester } from "../test-utils";
import { noRuntimeGlobals } from "./no-runtime-globals";

tester.run("no-runtime-globals", noRuntimeGlobals, {
  valid: [
    "const run = (process, Bun) => process(Bun)",
    "const api = { process: task, Bun: runtime }; api.process(api.Bun)",
    "const run = (globalThis) => globalThis.process",
    "const run = (globalThis) => (globalThis as any).Bun",
    "let p; ({ process: p } = other)",
    "Config.string('PORT')",
  ],
  invalid: [
    "process.env.PORT",
    "const p = process",
    "Bun.file(path)",
    "typeof Bun",
    "globalThis.Bun.serve({})",
    "globalThis['process'].env",
    "(globalThis as any).Bun.file('x')",
    "(globalThis! satisfies typeof globalThis).process",
    "let p; ({ process: p } = globalThis)",
    "let b; ({ ['Bun']: b } = globalThis as any)",
    "globalThis['\\x42un']",
    "const { process: p } = globalThis",
    "const data = { process }",
  ].map((code) => ({ code, errors: [/Avoid global/] })),
});
