import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { SiteThemeSwitcher } from "@/components/site-appearance";
import { getLocale } from "@/paraglide/runtime";

export const Preview = Html.component({
  name: "ThemeSwitcherPreview",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: {},
  view: (h) => SiteThemeSwitcher(h, { props: { locale: getLocale() } }),
});
