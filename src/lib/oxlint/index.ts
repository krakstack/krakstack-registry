import { recommended } from "@effect/tsgo/oxlint-presets";
import type { OxlintConfig } from "oxlint";
import shared from "../../../oxlint.krakstack.json" with { type: "json" };
import starter from "../../../registry/items/lint-format/oxlintrc.json" with { type: "json" };

// Oxlint validates rule options at load time. Keep file-relative JSON
// references out of the config imported by the consuming project.
const { $schema: _schema, ...settings }: Record<string, unknown> = shared;
const preset: OxlintConfig = {
  ...settings,
  extends: [recommended],
  jsPlugins: ["@krak-stack/registry/oxlint/plugin"],
  ignorePatterns: starter.ignorePatterns,
};

export default preset;
