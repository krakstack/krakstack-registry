import { m } from "@/paraglide/messages";

export const themeSwitcherPreviewExamples = () => [
  {
    key: "animated",
    label: m.theme_switcher_preview_animated(),
    props: { animate: true },
  },
  {
    key: "unanimated",
    label: m.theme_switcher_preview_unanimated(),
    props: { animate: false },
  },
];
