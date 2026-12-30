import { tester } from "../test-utils";
import { preferRedactedConfig } from "./prefer-redacted-config";

tester.run("prefer-redacted-config", preferRedactedConfig, {
  valid: [
    'import { Config } from "effect"; Config.Redacted("API_KEY")',
    'import { Config } from "effect"; Config.String("API_KEY_ID")',
    'import { Config } from "effect"; Config.String("TOKEN_URL")',
    'import { Config } from "other"; Config.String("PASSWORD")',
    'import { String as read } from "effect/Config"; const f = (read) => read("TOKEN")',
    'import { Redacted } from "effect/Config"; Redacted("TOKEN")',
  ],
  invalid: [
    'import { Config } from "effect"; Config.String("DATABASE_PASSWORD")',
    'import { Config } from "effect"; Config.NonEmptyString("CLIENT_SECRET")',
    'import { Config as C } from "effect"; C.String("SERVICE_API_KEY")',
    'import * as C from "effect/Config"; C.String("ACCESS_TOKEN")',
    'import { String as read } from "effect/Config"; read("API_KEY")',
    'import { NonEmptyString } from "effect/Config"; NonEmptyString("PASSWORD")',
  ].map((code) => ({ code, errors: [/Config\.Redacted/] })),
});
