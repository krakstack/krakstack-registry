import type { Plugin } from "@oxlint/plugins";
import { noDynamicSpanNames, requireNamedEffectFn } from "./rules/effect-spans";
import { preferEffectFn } from "./rules/prefer-effect-fn";
import { noManualEffectRuntimeInTests } from "./rules/no-manual-effect-runtime-in-tests";
import { noReactPrimitivesInHtml } from "./rules/no-react-primitives-in-html";
import { noRuntimeGlobals } from "./rules/no-runtime-globals";
import { noRuntimeImports } from "./rules/no-runtime-imports";
import { preferEffectHttp } from "./rules/prefer-effect-http";
import { preferEffectcn } from "./rules/prefer-effectcn";
import { preferRedactedConfig } from "./rules/prefer-redacted-config";
import { preferSchemaJson } from "./rules/prefer-schema-json";
import { requireOpenApiAnnotations } from "./rules/require-openapi-annotations";
import { requireSuppressionReason } from "./rules/require-suppression-reason";

const plugin: Plugin = {
  meta: { name: "krak-stack" },
  rules: {
    "require-named-effect-fn": requireNamedEffectFn,
    "no-dynamic-span-names": noDynamicSpanNames,
    "prefer-effect-fn": preferEffectFn,
    "no-manual-effect-runtime-in-tests": noManualEffectRuntimeInTests,
    "prefer-redacted-config": preferRedactedConfig,
    "require-openapi-annotations": requireOpenApiAnnotations,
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
