import { expect, it } from "@effect/vitest";
import { build } from "esbuild";

it("drops unrelated generated schemas from a provider consumer", async () => {
  const result = await build({
    stdin: {
      contents: `export { Cluster, BackupSpecSchema } from "@krak-stack/registry/providers/cnpg";`,
      resolveDir: import.meta.dirname,
    },
    external: ["alchemy", "@alchemy.run/kubernetes", "effect"],
    bundle: true,
    format: "esm",
    minify: true,
    write: false,
  });
  const output = result.outputFiles[0].text;
  expect(output).toContain("BackupSpecSchema");
  expect(output).not.toContain("ClusterSpecSchema");
  expect(output).not.toContain("ClusterStatusSchema");
  expect(output).not.toContain("KubectlLocalPort");
  expect(output).not.toContain("CNPGDatabaseNamespace");
});
