import { useSyncExternalStore } from "react";
import {
  readSiteTheme,
  setSiteTheme,
  subscribeToSiteTheme,
} from "@/lib/site-theme";
import { getLocale } from "@/paraglide/runtime";
import { ThemeSwitcher, type Theme } from "./.";

export const Preview = () => {
  const theme = useSyncExternalStore<Theme>(
    subscribeToSiteTheme,
    readSiteTheme,
    () => "system",
  );
  return (
    <ThemeSwitcher value={theme} locale={getLocale()} onChange={setSiteTheme} />
  );
};
