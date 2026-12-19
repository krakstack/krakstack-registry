# Theme Switcher

Use `ThemeSwitcher` with a controlled `value` and `onChange`. Wrap your TanStack Router app with `ThemeProvider` and use `useTheme` to connect the switcher to it. The provider persists the choice in `localStorage`, applies the effective theme to the document, and uses `ScriptOnce` to avoid a flash of the wrong theme at startup.

In Effect UI HTML, handle `ThemeChanged` in the host. The HTML switcher does not write to storage or set a document theme; the host owns those effects.

When a selection changes the effective light or dark theme, the new theme expands from the switcher button. Apply the theme when handling `onChange` or `ThemeChanged` so the browser can capture it. Set `animate={false}` in React or `animate: false` in the Effect UI HTML props to switch instantly. Reduced motion and browsers without support also switch instantly.

The preview changes this registry site’s theme and saves your preference. Customize the trigger with `className` and the portalled menu with `contentClassName`. English and French labels follow `KrakstackProvider` unless overridden.
