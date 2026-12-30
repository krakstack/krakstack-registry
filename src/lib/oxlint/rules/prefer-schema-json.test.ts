import { tester } from "../test-utils";
import { preferSchemaJson } from "./prefer-schema-json";

tester.run("prefer-schema-json", preferSchemaJson, {
  valid: [
    "Schema.fromJsonString(Row)",
    "const decode = (JSON) => JSON.parse(s)",
  ],
  invalid: [{ code: "JSON.parse(s)", errors: [/Schema.fromJsonString/] }],
});
