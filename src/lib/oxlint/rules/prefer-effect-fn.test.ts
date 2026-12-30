import { tester } from "../test-utils";
import { preferEffectFn } from "./prefer-effect-fn";

const effect = `import { Effect as E } from "effect";`;
const gen = `E.gen(function* () { yield* task })`;

tester.run("prefer-effect-fn", preferEffectFn, {
  valid: [
    `${effect} const program = ${gen}`,
    `${effect} const makeService = () => ${gen}`,
    `${effect} E.forEach(items, () => ${gen})`,
    `${effect} E.matchEffect(task, { onSuccess: () => ${gen} })`,
    `${effect} const read = () => ${gen}.pipe(E.withSpan("Users.read"))`,
    `${effect} const f = (E) => ${gen}`,
    `${effect} const read = E.fn("Users.read")(function* () { yield* task })`,
    `import { Effect as E } from "other"; const read = () => ${gen}`,
    `const read = SqlSchema.findOne({ Request, Result, execute })`,
  ],
  invalid: [
    `${effect} export const read = (id: string) => ${gen}`,
    `${effect} function read() { return ${gen}.pipe(E.asVoid) }`,
    `${effect} const service = { read: () => ${gen} }`,
    `${effect} class Service { read() { return ${gen} } }`,
    `import { gen as program } from "effect/Effect"; const read = () => program(function* () {})`,
  ].map((code) => ({ code, errors: [/reusable generator/] })),
});
