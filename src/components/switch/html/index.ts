import { Html } from "effect/ui/html";
import { Switch as KitSwitch } from "effect/ui/kit";
import { krakstackLocaleRead } from "@/components/krakstack-provider/html";
import { resolveSwitchClasses } from "../classes";
import {
  switchBehaviours,
  switchLabels,
  SwitchMessage,
  switchOptions,
} from "../index";

export type { SwitchProps } from "../schema";

export const Switch = Html.component({
  ...switchOptions,
  reads: { localeConfig: krakstackLocaleRead },
}).make({
  ...switchBehaviours,
  view: (h, model) => {
    const props = h.props;
    const slots = resolveSwitchClasses(props);
    const text = switchLabels(
      props.locale ?? h.reads.localeConfig?.locale,
      props.labels,
    );
    return KitSwitch(h, {
      props: { ...props, checked: props.checked ?? model },
      onToggle: ({ checked }) => SwitchMessage.Toggled({ checked }),
      view: (parts) =>
        parts
          .root(
            h.button.class(slots.root).attrs({
              id: props.id,
              "aria-label": props["aria-label"],
              "aria-labelledby": props["aria-labelledby"],
              "aria-describedby": props["aria-describedby"],
              "data-slot": "switch",
              "data-variant": props.variant ?? "rectangular",
            }),
          )
          .children(
            ...(props.showText === false
              ? []
              : [
                  h.span
                    .attr("aria-hidden", "true")
                    .class(slots.on)
                    .children(text.on),
                  h.span
                    .attr("aria-hidden", "true")
                    .class(slots.off)
                    .children(text.off),
                ]),
            parts.thumb(
              h.span.attr("data-slot", "switch-thumb").class(slots.thumb),
            ),
          ),
    });
  },
});
