import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";

export const switchExamples = () =>
  (["rectangular", "rounded"] as const).flatMap((variant) =>
    [true, false].map((showText) => ({
      key: `${variant}-${showText}`,
      props: {
        variant,
        showText,
        // Exercise label visibility with a consumer-provided track.
        classes:
          variant === "rounded" && showText
            ? {
                root: "relative inline-grid h-7 min-w-14 grid-cols-2 items-center rounded-full bg-secondary text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-checked:bg-primary data-checked:text-primary-foreground",
              }
            : undefined,
        defaultChecked: !showText,
        locale: getLocale(),
      },
      label: `${variant === "rectangular" ? m.switch_rectangular() : m.switch_rounded()} · ${showText ? m.switch_with_text() : m.switch_without_text()}`,
    })),
  );
