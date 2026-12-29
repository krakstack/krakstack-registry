import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Switch } from "./html";

it.effect("requests a controlled change without changing the host value", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Switch, {
      "aria-label": "Alerts",
      checked: false,
      defaultChecked: true,
    });
    const control = HtmlLocator.role("switch", { name: "Alerts" });
    scene.click(control).emitted({ _tag: "CheckedChanged", checked: true });
    scene.expect(control).toHaveAttribute("aria-checked", "false");
  }),
);
