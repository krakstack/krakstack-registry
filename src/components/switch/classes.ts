import { cn } from "@/lib/utils";
import type { SwitchProps } from "./schema";

export const resolveSwitchClasses = ({
  classes,
  className,
  animated,
  variant,
}: SwitchProps) => {
  const rounded = variant === "rounded";
  const text = cn(
    classes?.text ?? "px-0.5 text-center text-[9px] font-bold",
    animated &&
      "group-focus-visible/switch:transition-none motion-safe:transition-opacity motion-safe:duration-150",
  );
  return {
    root: cn(
      "group/switch",
      classes?.root ??
        cn(
          "bg-muted text-muted-foreground ring-input data-checked:bg-primary data-checked:text-primary-foreground relative inline-grid h-7 min-w-14 shrink-0 grid-cols-2 items-center ring-1 select-none ring-inset",
          "focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2 data-disabled:opacity-50",
          rounded ? "rounded-full" : "rounded-[4px]",
        ),
      animated &&
        "focus-visible:transition-none motion-safe:transition-colors motion-safe:duration-150",
      className,
    ),
    on: cn(text, "opacity-0 group-data-checked/switch:opacity-100"),
    off: cn(text, "group-data-checked/switch:opacity-0"),
    thumb: cn(
      classes?.thumb ??
        cn(
          "bg-background ring-border pointer-events-none absolute start-[3px] top-[3px] size-[22px] shadow-sm ring-1 data-checked:start-[calc(100%-25px)]",
          rounded ? "rounded-full" : "rounded-[3px]",
        ),
      animated &&
        "group-focus-visible/switch:transition-none motion-safe:transition-[inset-inline-start] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.2,0.8,0.2,1)]",
    ),
  };
};
