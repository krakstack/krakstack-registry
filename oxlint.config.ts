import preset from "@krak-stack/registry/oxlint";
import type { OxlintConfig } from "oxlint";

export default {
  ...preset,
  ignorePatterns: [
    ...(preset.ignorePatterns ?? []),
    "src/lib/providers/**/*.generated.ts",
  ],
  overrides: [
    ...(preset.overrides ?? []),
    {
      files: ["src/services/events/migrations.ts"],
      rules: {
        "eslint/no-restricted-properties": "off",
      },
    },
    {
      files: ["src/components/virtualized-combobox/react/index.tsx"],
      rules: {
        "react/incompatible-library": "warn",
      },
    },
    {
      files: [
        "e2e/**/*.ts",
        "playwright.config.ts",
        "playwright.production.config.ts",
        "vite.config.ts",
        "src/services/test-host.ts",
        "src/services/persistence-workerd.test.ts",
        "src/services/assets/workerd.test.ts",
        "src/services/agent/index.test.ts",
        "src/services/webhooks/http-client.test.ts",
        "src/lib/providers/sops/index.test.ts",
        "scripts/project-deploy.test.ts",
        "server.node.ts",
        "packages/notifications/build-admin.ts",
        "packages/registry/build.ts",
        "scripts/consumer-primitives.ts",
        "scripts/fixtures/cnpg-smoke.ts",
      ],
      rules: {
        "krak-stack/no-runtime-globals": "off",
      },
    },
    {
      files: [
        "e2e/data-table.spec.ts",
        "e2e/send-*.spec.ts",
        "e2e/support-migration.spec.ts",
        "packages/notifications/src/admin/client/exports.test.ts",
        "packages/notifications/src/internal/email-requests.ts",
        "packages/notifications/test/email-adapters.test.ts",
        "packages/notifications/vitest.config.ts",
        "scripts/consumer-primitives.ts",
        "scripts/normalize-registry-source.test.ts",
        "scripts/project-deploy.test.ts",
        "server.node.ts",
        "src/services/clamav/index.test.ts",
        "src/services/events/vitest.config.ts",
      ],
      rules: {
        "krak-stack/no-runtime-imports": "off",
      },
    },
    {
      files: ["e2e/**/*.spec.ts", "src/services/assets/workerd.test.ts"],
      rules: {
        "krak-stack/no-manual-effect-runtime-in-tests": "off",
      },
    },
    {
      files: [
        "e2e/data-table.spec.ts",
        "scripts/documented-schema-types.ts",
        "scripts/generate-{helm,kubectl,kubernetes}-types.ts",
        "scripts/runtime-schema-source.ts",
        "scripts/runtime-schema-source.test.ts",
        "scripts/schema-codegen.ts",
        "src/components/export/index.test.ts",
        "src/components/export/xlsx.ts",
        "src/components/registry-previews/react-preview-devtools.tsx",
        "src/services/assets/archive.ts",
        "src/services/assets/client/components/asset-input/html.test.ts",
        "src/services/assets/storage.test.ts",
        "src/services/assets/workerd.test.ts",
        "src/services/assets/zip.test.ts",
        "src/site-client.ts",
      ],
      rules: {
        "effecttsgo/experimental-api-usage": "off",
      },
    },
  ],
} satisfies OxlintConfig;
