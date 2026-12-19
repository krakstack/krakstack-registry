import { Schema } from "effect";
import { ThemeSchema, type Theme } from "@/components/theme-switcher/schema";

export const systemThemeQuery = "(prefers-color-scheme: dark)";
const themeChanged = "krakstack:theme-changed";

export const readSiteTheme = (): Theme => {
  const theme = document.documentElement.dataset.theme;
  return Schema.is(ThemeSchema)(theme) ? theme : "system";
};

export const subscribeToSiteTheme = (listener: () => void) => {
  document.addEventListener(themeChanged, listener);
  return () => document.removeEventListener(themeChanged, listener);
};

const applyTheme = (theme: Theme) => {
  const root = document.documentElement;
  const dark =
    theme === "dark" ||
    (theme === "system" && matchMedia(systemThemeQuery).matches);
  root.dataset.theme = theme;
  root.classList.toggle("dark", dark);
  root.classList.toggle("light", !dark);
};

export const setSiteTheme = (theme: Theme) => {
  applyTheme(theme);
  try {
    localStorage.setItem("theme", theme);
  } catch {
    /* Storage may be unavailable. */
  }
  document.dispatchEvent(new Event(themeChanged));
};

export const refreshSystemTheme = () => {
  if (readSiteTheme() === "system") applyTheme("system");
};
