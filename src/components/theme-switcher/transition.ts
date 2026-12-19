import type { Theme } from "./schema";

const transitionType = "krakstack-theme-reveal";

export const startThemeReveal = (
  trigger: HTMLButtonElement | null,
  current: Theme,
  next: Theme,
  update: () => void,
): ViewTransition | undefined => {
  const document = trigger?.ownerDocument;
  const browser = document?.defaultView;
  if (
    !trigger ||
    !document?.startViewTransition ||
    !browser?.CSS?.supports(
      `selector(:active-view-transition-type(${transitionType}))`,
    ) ||
    !browser.CSSStyleSheet ||
    browser.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  const system = browser.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  if (
    (current === "system" ? system : current) ===
    (next === "system" ? system : next)
  ) {
    return;
  }

  const { left, top, width, height } = trigger.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const x = left + width / 2;
  const y = top + height / 2;
  const radius = Math.hypot(
    Math.max(x, clientWidth - x),
    Math.max(y, clientHeight - y),
  );
  const center = `${x}px ${y}px`;

  // Ship the scoped rules with the component in both package and source installs.
  const sheet = new browser.CSSStyleSheet();
  sheet.replaceSync(`
    :root:active-view-transition-type(${transitionType})::view-transition-group(root),
    :root:active-view-transition-type(${transitionType})::view-transition-old(root) {
      animation: none;
    }
    :root:active-view-transition-type(${transitionType})::view-transition-old(root),
    :root:active-view-transition-type(${transitionType})::view-transition-new(root) {
      mix-blend-mode: normal;
    }
    :root:active-view-transition-type(${transitionType})::view-transition-new(root) {
      animation: ${transitionType} 450ms ease-out both;
    }
    @keyframes ${transitionType} {
      from { clip-path: circle(0 at ${center}); }
      to { clip-path: circle(${radius}px at ${center}); }
    }
  `);
  document.adoptedStyleSheets.push(sheet);
  const removeSheet = () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (candidate) => candidate !== sheet,
    );
  };

  try {
    const transition = document.startViewTransition({
      types: [transitionType],
      update,
    });
    void transition.ready.catch(() => {});
    void transition.finished.then(removeSheet, removeSheet);
    return transition;
  } catch {
    removeSheet();
  }
};
