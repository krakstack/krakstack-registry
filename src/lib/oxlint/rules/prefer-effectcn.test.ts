import { tester } from "../test-utils";
import { preferEffectcn } from "./prefer-effectcn";

const menu =
  'import { Menu as M } from "effect/ui/kit"; import { MenuPopup, MenuList } from "@/components/effectcn/menu";';
const combo =
  'import { Combobox } from "effect/ui/kit"; import { ComboboxItem } from "@/components/effectcn/combobox";';

tester.run("prefer-effectcn", preferEffectcn, {
  valid: [
    `${menu} M(h, { view: menu => MenuList(h, menu) })`,
    `${menu} M(h, { view: menu => items.map(menu => menu.list(h.div)) })`,
    `${combo} Combobox(h, { view: box => box.trigger(customButton) })`,
    `${combo} Combobox(h, { view: box => VirtualList(h, { view: list => list.item(options) }) })`,
    'import { type Props } from "effect/ui/kit"',
    'import { Dialog } from "effect/ui/kit"; host.childEmit(Dialog, event)',
    'import { VirtualList, Positioning } from "effect/ui/kit"; VirtualList(h, options); Positioning.Rect;',
    'import { Dialog } from "effect/ui/kit"; import { DialogBody } from "@/components/effectcn/dialog"; Dialog(h, options)',
    'import { ToggleGroup as Group } from "effect/ui/kit"; import { ToggleGroupRoot } from "@/components/effectcn/toggle-group"; Group(h, options)',
  ],
  invalid: [
    {
      code: `${menu} M(h, { view: sub => MenuPopup(h, sub).children(sub.list(h.div)) })`,
      errors: [/MenuList/],
    },
    {
      code: `${menu} M(h, { view: sub => sub.checkboxItem(options) })`,
      errors: [/MenuCheckboxItem/],
    },
    {
      code: `${combo} Combobox(h, { view: box => items.map(item => box.item(item)) })`,
      errors: [/ComboboxItem/],
    },
    {
      code: `${combo} Combobox(h, { view: box => box.inputGroup(h.div).children(box.input(h.input)) })`,
      errors: [/ComboboxInputGroup/, /ComboboxInput/],
    },
    {
      code: 'import { Dialog } from "effect/ui/kit"; Dialog(h, options)',
      errors: [/EffectCN/],
    },
    {
      code: 'import { Dialog, Menu } from "effect/ui/kit"; import { DialogBody } from "@/components/effectcn/dialog"; Dialog(h, options); Menu(h, options)',
      errors: [/EffectCN/],
    },
    {
      code: 'import { Dialog } from "effect/ui/kit"; import type { DialogParts } from "@/components/effectcn/dialog"; Dialog(h, options)',
      errors: [/EffectCN/],
    },
  ],
});
