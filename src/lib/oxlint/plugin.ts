import type { Plugin } from "@oxlint/plugins";
import { noManualEffectRuntimeInTests } from "./rules/no-manual-effect-runtime-in-tests";
import { noReactPrimitivesInHtml } from "./rules/no-react-primitives-in-html";
import { noRuntimeGlobals } from "./rules/no-runtime-globals";
import { noRuntimeImports } from "./rules/no-runtime-imports";
import { preferEffectHttp } from "./rules/prefer-effect-http";
import { preferEffectcn } from "./rules/prefer-effectcn";
import { preferRedactedConfig } from "./rules/prefer-redacted-config";
import { preferSchemaJson } from "./rules/prefer-schema-json";
import { requireSuppressionReason } from "./rules/require-suppression-reason";

const plugin: Plugin = {
  meta: { name: "krak-stack" },
  rules: {
    "no-manual-effect-runtime-in-tests": noManualEffectRuntimeInTests,
    "prefer-redacted-config": preferRedactedConfig,
    "require-suppression-reason": requireSuppressionReason,
    "no-runtime-globals": noRuntimeGlobals,
    "no-runtime-imports": noRuntimeImports,
    "prefer-effect-http": preferEffectHttp,
    "prefer-schema-json": preferSchemaJson,
    "no-react-primitives-in-html": noReactPrimitivesInHtml,
    "prefer-effectcn": preferEffectcn,
  },
};
export default plugin;
