import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { SiteThemeSwitcher } from "@/components/site-appearance";
import { getLocale } from "@/paraglide/runtime";
import { themeSwitcherPreviewExamples } from "../index.preview";

export const Preview = Html.component({
  name: "ThemeSwitcherPreview",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: {},
  view: (h) => {
    const locale = getLocale();
    return h.div.class("flex flex-wrap justify-center gap-6").children(
      ...themeSwitcherPreviewExamples().map(({ key, label, props }) =>
        h.div
          .key(key)
          .class("flex flex-col items-center gap-2")
          .attr("role", "group")
          .attr("aria-label", label)
          .children(
            SiteThemeSwitcher(h, { key, props: { ...props, locale } }),
            h.span.class("text-muted-foreground text-sm").children(label),
          ),
      ),
    );
  },
});
