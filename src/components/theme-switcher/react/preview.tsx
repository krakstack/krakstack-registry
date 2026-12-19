import { useSyncExternalStore } from "react";
import {
  readSiteTheme,
  setSiteTheme,
  subscribeToSiteTheme,
} from "@/lib/site-theme";
import { getLocale } from "@/paraglide/runtime";
import { themeSwitcherPreviewExamples } from "../index.preview";
import { ThemeSwitcher, type Theme } from "./.";

export const Preview = () => {
  const theme = useSyncExternalStore<Theme>(
    subscribeToSiteTheme,
    readSiteTheme,
    () => "system",
  );
  const locale = getLocale();
  return (
    <div className="flex flex-wrap justify-center gap-6">
      {themeSwitcherPreviewExamples().map(({ key, label, props }) => (
        <div
          key={key}
          className="flex flex-col items-center gap-2"
          role="group"
          aria-label={label}
        >
          <ThemeSwitcher
            {...props}
            value={theme}
            locale={locale}
            onChange={setSiteTheme}
          />
          <span className="text-muted-foreground text-sm">{label}</span>
        </div>
      ))}
    </div>
  );
};
