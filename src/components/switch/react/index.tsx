"use client";

import type { ComponentProps } from "react";
import { Switch as Primitive } from "@base-ui/react/switch";
import { useKrakstackLocale } from "@/components/krakstack-provider/react";
import { resolveSwitchClasses } from "../classes";
import { switchLabels } from "../index";
import type { SwitchProps as SharedProps } from "../schema";

export type SwitchProps = SharedProps &
  Omit<
    ComponentProps<typeof Primitive.Root>,
    keyof SharedProps | "children" | "nativeButton" | "render"
  >;

export const Switch = ({
  variant = "rectangular",
  showText = true,
  animated,
  locale,
  labels,
  className,
  classes,
  ...props
}: SwitchProps) => {
  const text = switchLabels(useKrakstackLocale(locale), labels);
  const slots = resolveSwitchClasses({ variant, animated, className, classes });
  return (
    <Primitive.Root
      {...props}
      nativeButton
      render={<button type="button" />}
      data-slot="switch"
      data-variant={variant}
      className={slots.root}
    >
      {showText && (
        <>
          <span aria-hidden="true" className={slots.on}>
            {text.on}
          </span>
          <span aria-hidden="true" className={slots.off}>
            {text.off}
          </span>
        </>
      )}
      <Primitive.Thumb data-slot="switch-thumb" className={slots.thumb} />
    </Primitive.Root>
  );
};
