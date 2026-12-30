import { tester } from "../test-utils";
import { noRuntimeImports } from "./no-runtime-imports";

tester.run("no-runtime-imports", noRuntimeImports, {
  valid: [
    'import { Path } from "effect"',
    'import { BunServices } from "@effect/platform-bun"',
    'import "./bun"',
    'import "fs-extra"',
    "import(`path${suffix}`)",
    'const read = (require) => require("node:path")',
  ],
  invalid: [
    'import { readFile } from "node:fs/promises"',
    'import { readFile } from "fs/promises"',
    'import "fs"',
    'require("path")',
    "import(`crypto`)",
    'import type { Socket } from "node:net"',
    'import "bun"',
    'import { Database } from "bun:sqlite"',
    'export * from "node:path"',
    'export { file } from "bun"',
    'import("node:http")',
    "import(`node:${module}`)",
    'require("node:os")',
    'import fs = require("node:fs")',
    'type Socket = import("node:net").Socket',
  ].map((code) => ({ code, errors: [/Effect services/] })),
});
