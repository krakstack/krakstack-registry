import { Monitor, Moon, Sun } from "lucide-react";
import { ScriptOnce } from "@tanstack/react-router";
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useKrakstackLocale } from "@/components/ui/krakstack-provider";
import { cn } from "@/lib/utils";
import { themeMessages } from "../index";
import { startThemeReveal } from "../transition";
import {
  themes,
  type Theme,
  type ThemeSwitcherProps as SharedProps,
} from "../schema";
export { themes } from "../schema";
export type {
  Theme,
  ThemeSwitcherMessages,
  ThemeSwitcherMessageTranslations,
} from "../schema";

const DEFAULT_THEME: Theme = "system";
const DEFAULT_SYSTEM_THEME: SystemTheme = "light";

export type SystemTheme = "dark" | "light";

type ThemeProviderState = {
  systemTheme: SystemTheme;
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

type ThemePayload = {
  systemTheme: SystemTheme;
  theme: Theme;
};

type ThemeProviderProps = {
  children: ReactNode;
  initialTheme?: ThemePayload;
  scriptDisabled?: boolean;
};

export type ThemeSwitcherProps = SharedProps & {
  onChange: (value: Theme) => void;
};

const ThemeProviderContext = createContext<ThemeProviderState | null>(null);

const iconForTheme = {
  light: Sun,
  dark: Moon,
  system: Monitor,
} as const;

const themeScript = `(function() {
  try {
    const theme = localStorage.getItem('theme') || 'auto';
    const preference = theme === 'auto' ? 'system' : theme;
    const resolved = theme === 'auto' || theme === 'system'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    document.documentElement.dataset.theme = preference;
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(resolved);
  } catch (e) {}
})();`;

const isTheme = (value: string | undefined): value is Theme =>
  value === "light" || value === "dark" || value === "system";

const currentSystemTheme = (): SystemTheme =>
  window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

const applyDocumentTheme = ({ theme, systemTheme }: ThemePayload) => {
  const resolvedTheme = theme === "system" ? systemTheme : theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.remove("light", "dark");
  document.documentElement.classList.add(resolvedTheme);
};

const readBrowserTheme = (initialTheme?: ThemePayload): ThemePayload => {
  const theme = window.localStorage.getItem("theme") ?? undefined;

  return {
    theme: isTheme(theme) ? theme : (initialTheme?.theme ?? DEFAULT_THEME),
    systemTheme: currentSystemTheme(),
  };
};

const persistTheme = (payload: ThemePayload) => {
  window.localStorage.setItem("theme", payload.theme);
};

const makeThemeStore = (initialTheme?: ThemePayload) => {
  const initial = initialTheme ?? {
    theme: DEFAULT_THEME,
    systemTheme: DEFAULT_SYSTEM_THEME,
  };
  let current = initial;
  const listeners = new Set<() => void>();
  const update = (payload: ThemePayload, persist: boolean) => {
    current = payload;
    if (persist) persistTheme(payload);
    applyDocumentTheme(payload);
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => current,
    getServerSnapshot: () => initial,
    setTheme: (theme: Theme) => update({ ...current, theme }, true),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      update(readBrowserTheme(initialTheme), false);
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const syncSystemTheme = () => {
        const systemTheme = media.matches ? "dark" : "light";
        if (current.systemTheme !== systemTheme)
          update({ ...current, systemTheme }, true);
      };
      media.addEventListener("change", syncSystemTheme);
      return () => {
        listeners.delete(listener);
        media.removeEventListener("change", syncSystemTheme);
      };
    },
  };
};

export const ThemeProvider = ({
  children,
  initialTheme,
  scriptDisabled,
}: ThemeProviderProps) => {
  const [store] = useState(() => makeThemeStore(initialTheme));
  const payload = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  const value = useMemo(
    () => ({ ...payload, setTheme: store.setTheme }),
    [payload, store],
  );

  return (
    <>
      {scriptDisabled ? null : <ScriptOnce>{themeScript}</ScriptOnce>}
      <ThemeProviderContext.Provider value={value}>
        {children}
      </ThemeProviderContext.Provider>
    </>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeProviderContext);

  if (!context) throw new Error("useTheme must be used within a ThemeProvider");

  return context;
};

export const ThemeSwitcher = ({
  animate = true,
  className,
  contentClassName,
  locale: localeOverride,
  messages,
  options = themes,
  value,
  onChange,
}: ThemeSwitcherProps) => {
  const locale = useKrakstackLocale(localeOverride);
  const labels = themeMessages(locale, messages);
  const Icon = iconForTheme[value];
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            ref={trigger}
            variant="outline"
            size="icon"
            aria-label={labels.title}
            className={className}
          >
            <Icon aria-hidden="true" />
            <span className="sr-only">{labels.title}</span>
          </Button>
        }
      />
      <DropdownMenuContent className={cn("w-32", contentClassName)}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{labels.title}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            aria-label={labels.title}
            value={value}
            onValueChange={(theme) => {
              const selected = options.find((option) => option === theme);
              if (!selected) return;
              if (
                animate &&
                startThemeReveal(trigger.current, value, selected, () =>
                  flushSync(() => onChange(selected)),
                )
              ) {
                return;
              }
              onChange(selected);
            }}
          >
            {options.map((theme) => (
              <DropdownMenuRadioItem key={theme} value={theme} closeOnClick>
                <ThemeOptionIcon theme={theme} />
                <span>{labels[theme]}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const ThemeOptionIcon = ({ theme }: { theme: Theme }) => {
  const Icon = iconForTheme[theme];

  return <Icon aria-hidden="true" className="text-muted-foreground" />;
};
