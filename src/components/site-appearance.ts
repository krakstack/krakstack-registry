import { Effect, Schema } from "effect";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { LocaleSwitcher } from "@/components/locale-switcher/html";
import { ThemeSwitcher } from "@/components/theme-switcher/html";
import { ThemeSchema } from "@/components/theme-switcher/schema";
import { DocsLocale } from "@/services/docs/schema";
import { setLocale } from "@/paraglide/runtime";
import {
  readSiteTheme,
  refreshSystemTheme,
  setSiteTheme,
  subscribeToSiteTheme,
  systemThemeQuery,
} from "@/lib/site-theme";

const ThemeMessage = UiSchema.TaggedEnum({
  Changed: { theme: ThemeSchema },
  SelectedTheme: { theme: ThemeSchema },
});

const Message = UiSchema.TaggedEnum({
  SystemChanged: {},
  SelectedLocale: { locale: Schema.String },
});

const SetTheme = Command.make(
  "Site/SetTheme",
  { args: { theme: ThemeSchema } },
  ({ theme }) => Effect.sync(() => setSiteTheme(theme)),
);

const RefreshSystemTheme = Command.make(
  "Site/RefreshSystemTheme",
  { args: {} },
  () => Effect.sync(refreshSystemTheme),
);

export const SiteThemeSwitcher = Html.component({
  name: "SiteThemeSwitcher",
  props: Schema.Struct({
    locale: DocsLocale,
    animate: Schema.optional(Schema.Boolean),
  }),
  model: ThemeSchema,
  message: ThemeMessage,
  restore: false,
}).make({
  init: () => "system",
  update: {
    Changed: ($, { theme }) => $.set(theme),
    SelectedTheme: ($, { theme }) =>
      $.run(SetTheme.make({ theme }).pipe(Command.asNoop)),
  },
  subscriptions: () => [
    Subscription.direct<undefined, typeof ThemeMessage.Type>(
      "Site/SiteTheme",
      undefined,
      undefined,
      (_, { emit }) => {
        const sync = () =>
          emit(ThemeMessage.Changed({ theme: readSiteTheme() }));
        return { start: sync, close: subscribeToSiteTheme(sync) };
      },
    ),
  ],
  view: (h, value) =>
    ThemeSwitcher(h, {
      props: { ...h.props, value },
      onEmit: {
        ThemeChanged: ({ value }) =>
          ThemeMessage.SelectedTheme({ theme: value }),
      },
    }),
});

const SetLocale = Command.make(
  "Site/SetLocale",
  { args: { locale: DocsLocale } },
  ({ locale }) => Effect.promise(() => Promise.resolve(setLocale(locale))),
);

export const SiteAppearance = Html.component({
  name: "SiteAppearance",
  props: Schema.Struct({ locale: DocsLocale }),
  model: Schema.Null,
  message: Message,
  restore: false,
}).make({
  init: () => null,
  update: {
    SystemChanged: ($) =>
      $.run(RefreshSystemTheme.make({}).pipe(Command.asNoop)),
    SelectedLocale: ($, { locale }) =>
      Schema.is(DocsLocale)(locale)
        ? $.run(SetLocale.make({ locale }).pipe(Command.asNoop))
        : $.model,
  },
  subscriptions: () => [
    HtmlSubscription.onMediaQuery(systemThemeQuery, () =>
      Message.SystemChanged(),
    ),
  ],
  view: (h) =>
    h.div.class("flex items-center gap-1").children(
      SiteThemeSwitcher(h, { props: { locale: h.props.locale } }),
      LocaleSwitcher(h, {
        props: { locale: h.props.locale, locales: ["en", "fr"] },
        onEmit: { LocaleChanged: Message.SelectedLocale },
      }),
    ),
});
