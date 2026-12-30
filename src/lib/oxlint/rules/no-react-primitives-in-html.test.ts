import { tester } from "../test-utils";
import { noReactPrimitivesInHtml } from "./no-react-primitives-in-html";

const button = 'import { Button } from "@/components/ui/button"';
tester.run("no-react-primitives-in-html", noReactPrimitivesInHtml, {
  valid: [
    { filename: "src/card/react/index.tsx", code: button },
    {
      filename: "src/card/html.ts",
      code: 'import { Button } from "@/components/effectcn/button"',
    },
    {
      filename: "src/card/html.ts",
      code: 'import type { Props } from "@/components/ui/button"',
    },
  ],
  invalid: [
    {
      filename: "src/card/html/index.ts",
      code: button,
      errors: [/EffectCN/],
    },
    {
      code: `${button}; import { Html } from "effect/ui/html"`,
      errors: [/EffectCN/],
    },
    {
      filename: "src/client/effect-ui/view.ts",
      code: 'import { Table } from "@krak-stack/registry/table/react"',
      errors: [/EffectCN/],
    },
  ],
});
