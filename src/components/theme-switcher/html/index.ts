import { Effect, Option } from "effect";
import { Command, Renderer } from "effect/ui";
import { Html } from "effect/ui/html";
import { Menu } from "effect/ui/kit";
import {
  MenuGroup,
  MenuLabel,
  MenuPopup,
  MenuPositioner,
  MenuRadioItem,
  MenuRadioGroup,
  MenuTrigger,
} from "@/components/effectcn/menu";
import { krakstackLocaleRead } from "@/components/krakstack-provider/html";
import { Monitor, Moon, Sun } from "@/lib/lucide-effect";
import { cn } from "@/lib/utils";
import {
  ThemeSwitcherMessage as Message,
  themeMessages,
  themeSwitcherBehaviours,
  themeSwitcherOptions,
} from "../index";
import { ThemeSchema, themes } from "../schema";
import { startThemeReveal } from "../transition";
export { themes } from "../schema";
export type {
  Theme,
  ThemeSwitcherProps,
  ThemeSwitcherMessageTranslations,
  ThemeSwitcherMessages,
} from "../schema";

const icons = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

const Trigger = Html.ref("ThemeSwitcherTrigger", "button");
const RevealTheme = Command.make(
  "ThemeSwitcher/RevealTheme",
  { args: { current: ThemeSchema, next: ThemeSchema }, mode: "switch" },
  ({ current, next }) =>
    Renderer.Refs.use((refs) => refs.lookup(Trigger)).pipe(
      Effect.flatMap((trigger) =>
        Effect.callback<ReturnType<typeof Message.Picked>>((resume) => {
          const pick = () =>
            resume(Effect.succeed(Message.Picked({ value: next })));
          const transition = startThemeReveal(
            Option.getOrNull(trigger),
            current,
            next,
            pick,
          );
          if (!transition) {
            pick();
            return;
          }
          return Effect.sync(() => transition.skipTransition());
        }),
      ),
    ),
);

export const ThemeSwitcher = Html.component({
  ...themeSwitcherOptions,
  reads: { localeConfig: krakstackLocaleRead },
}).make({
  ...themeSwitcherBehaviours,
  update: ($, message) => {
    if (message._tag !== "RequestedReveal") {
      return themeSwitcherBehaviours.update($, message);
    }
    return $.run(
      RevealTheme.make({ current: $.props.value, next: message.value }),
    );
  },
  view: (h, open) => {
    const {
      animate = true,
      value,
      options = themes,
      messages,
      locale,
      className,
      contentClassName,
    } = h.props;
    const copy = themeMessages(
      locale ?? h.reads.localeConfig?.locale,
      messages,
    );
    const items = options.map((theme) => ({
      value: theme,
      label: copy[theme] ?? theme,
      checked: theme === value,
    }));
    return Menu(h, {
      props: { open, items },
      onEmit: {
        RequestedOpen: () => Message.Opened(),
        RequestedClose: () => Message.Closed(),
        Picked: ({ value: picked }) => {
          const theme = options.find((theme) => theme === picked);
          if (!theme || theme === value) return;
          return animate
            ? Message.RequestedReveal({ value: theme })
            : Message.Picked({ value: theme });
        },
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div.children(
          MenuTrigger(h, menu, { class: className, size: "icon" })
            .ref(Trigger)
            .attr("aria-label", copy.title)
            .children(icons[value](h)),
          MenuPositioner(h, menu, { class: "z-50" }).children(
            MenuPopup(h, menu, {
              class: cn(
                "w-32 min-w-0 motion-reduce:transition-none",
                contentClassName,
              ),
            }).children(
              MenuGroup(h, menu, { group: "themes" }).children(
                MenuLabel(h, menu, { group: "themes" }).children(copy.title),
                MenuRadioGroup(h, menu, { label: copy.title }).children(
                  ...items.map(({ value, label }) =>
                    MenuRadioItem(h, menu, {
                      value,
                      closeOnClick: true,
                    }).children(
                      icons[value](h, { size: 16 }),
                      h.span.class("flex-1").children(label),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
    });
  },
});
