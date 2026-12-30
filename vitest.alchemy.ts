import { defineConfig, mergeConfig } from "vitest/config";
import vite from "./vite.config";

// The standalone Node, workerd and service matrix commands manage their own fixtures.
export default mergeConfig(
  vite,
  defineConfig({
    test: {
      globalSetup: ["./tests/database.ts"],
      maxWorkers: 2,
      testTimeout: 30_000,
    },
  }),
);
