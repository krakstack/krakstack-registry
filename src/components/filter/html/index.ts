import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Menu, Select } from "effect/ui/kit";
import { Button } from "@/components/effectcn/button";
import { ButtonGroup } from "@/components/effectcn/button-group";
import { Input } from "@/components/effectcn/input";
import {
  MenuCheckboxItem,
  MenuItem,
  MenuList,
  MenuPopup,
  MenuPositioner,
  MenuRadioItem,
  MenuSeparator,
  MenuSubTrigger,
  MenuTrigger,
  type MenuParts,
} from "@/components/effectcn/menu";
import { MenubarTrigger } from "@/components/effectcn/menubar";
import {
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectList,
  SelectPopup,
  SelectPositioner,
  SelectTrigger,
  SelectValue,
} from "@/components/effectcn/select";
import { krakstackLocaleRead } from "@/components/krakstack-provider/html";
import { ListFilter, Plus, RotateCcw, X } from "@/lib/lucide-effect";
import { cn } from "@/lib/utils";
import {
  filterBehaviours,
  filterOptions,
  filterEditorBehaviours,
  filterEditorOptions,
  FilterEditorMessage as Edit,
  FilterMessage as Message,
  filterMessages,
  activeFieldFilters,
  filterChoices,
  type FilterChoice,
  filterOperators,
  filterSummary,
  filterToolbarFields,
} from "../index";
import {
  filterEditorClasses,
  filterMenuClasses,
  filterToolbarClasses,
} from "../classes";
import {
  TextFilterOperator,
  type ColumnFilter,
  type FilterField,
} from "../schema";

export { FilterSchema } from "../schema";
export type { FilterField, FilterLabels } from "../schema";

const propsSchema = Schema.Struct({
  ...filterOptions.props.fields,
  customTrigger: Schema.optionalKey(Schema.Boolean),
  triggerClassName: Schema.optionalKey(Schema.String),
}).annotate({ identifier: "HtmlFilterProps" });
export type FilterProps = typeof propsSchema.Type;

const isOperator = Schema.is(TextFilterOperator);

export const FilterEditor = Html.component(filterEditorOptions).make({
  ...filterEditorBehaviours,
  view: (h, { draft, invalid, operatorOpen }) => {
    const labels = filterMessages(h.props.locale, h.props.labels);
    const { kind } = h.props.field;
    const type = kind === "number" || kind === "date" ? kind : "text";
    const operators = filterOperators(labels);
    const input = (field: "primary" | "secondary", label: string) =>
      h.label.class(cn("grid text-sm", filterEditorClasses.field)).children(
        label,
        Input(h, {
          element: h.input.attrs({
            type,
            step: type === "number" ? "any" : undefined,
            "aria-invalid": invalid ? "true" : undefined,
          }),
          props: { value: draft[field] },
          onUpdate: ({ value }) => Edit.InputChanged({ field, value }),
        }).on("keydown", ({ key }) =>
          key === "Enter" ? Edit.Applied() : undefined,
        ),
      );
    return h.div
      .class(cn("grid w-64 max-w-[80vw]", filterEditorClasses.spacing))
      .children(
        kind === "text" &&
          Select(h, {
            props: {
              open: operatorOpen,
              items: operators,
              value: draft.operator,
              alignItemWithTrigger: false,
            },
            onEmit: {
              RequestedOpen: () => Edit.OperatorMenuChanged({ open: true }),
              RequestedClose: () => Edit.OperatorMenuChanged({ open: false }),
              Picked: ({ value }) =>
                isOperator(value)
                  ? Edit.OperatorChanged({ operator: value })
                  : undefined,
              Settled: () => undefined,
            },
            view: (select) =>
              h.div.class(cn("grid", filterEditorClasses.field)).children(
                SelectLabel(h, select, { class: "mb-0" }).children(
                  labels.filterOperator,
                ),
                SelectTrigger(h, select, {
                  class: "w-full min-w-0",
                }).children(SelectValue(h, select), SelectIcon(h, select)),
                SelectPositioner(h, select).children(
                  SelectPopup(h, select, { size: "sm" }).children(
                    SelectList(h, select).children(
                      operators.map(({ value, label }) =>
                        SelectItem(h, select, { value }).children(
                          SelectItemText(h, select).children(label),
                          SelectItemIndicator(h, select, { value }),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          }),
        input(
          "primary",
          kind === "text"
            ? labels.filterValue
            : kind === "date"
              ? labels.filterFrom
              : labels.filterMin,
        ),
        kind !== "text" &&
          input(
            "secondary",
            kind === "date" ? labels.filterTo : labels.filterMax,
          ),
        invalid &&
          h.div
            .attr("role", "alert")
            .class(filterEditorClasses.alert)
            .children(labels.filterInvalid),
        h.div.class(filterEditorClasses.actions).children(
          Button(h, {
            size: "sm",
            class: filterEditorClasses.action,
            onPress: Edit.Applied(),
          }).children(labels.filterApply),
          h.props.current &&
            !h.props.hideClear &&
            Button(h, {
              size: "sm",
              variant: "outline",
              class: filterEditorClasses.action,
              onPress: Edit.Cleared(),
            }).children(X(h, { size: 16 }), labels.filterClear),
        ),
      );
  },
});

const clearKey = "clear";
type FilterMenuMessage = typeof Message.Type;
type MenuLabels = ReturnType<typeof filterMessages>;

const fieldMenu = (
  h: Html.H<FilterMenuMessage>,
  {
    field,
    current,
    labels,
    locale,
    open,
    parent,
    hideClear = false,
    onChange,
  }: {
    field: FilterField;
    current?: ColumnFilter | undefined;
    labels: MenuLabels;
    locale: string | undefined;
    open: boolean;
    parent?: MenuParts;
    hideClear?: boolean;
    onChange: (
      id: string,
      filter: ColumnFilter | null,
    ) => FilterMenuMessage | undefined;
  },
) => {
  const { id, kind } = field;
  const usesChoices = kind === "boolean" || kind === "values";
  const items: readonly FilterChoice[] = usesChoices
    ? [
        ...filterChoices(field, current, labels),
        ...(current && !hideClear
          ? [{ key: clearKey, label: labels.filterClear, filter: null }]
          : []),
      ]
    : [];
  const summary = current ? filterSummary(field, current, labels) : "";
  return Menu(h, {
    key: id,
    props: {
      parentItem: parent ? `field:${id}` : undefined,
      open,
      modal: false,
      align: parent ? undefined : "start",
      locale,
      items: items.map(({ key, label, checked }) => ({
        value: key,
        label,
        checked,
      })),
    },
    onEmit: {
      RequestedOpen: () =>
        parent ? Message.FieldOpened({ id }) : Message.EditOpened({ id }),
      RequestedClose: () => Message.FieldClosed({ id }),
      Picked: ({ value }) => {
        const item = items.find(({ key }) => key === value);
        return item && onChange(id, item.filter);
      },
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (menu) => {
      const trigger = parent
        ? MenuSubTrigger(h, parent, menu, { value: `field:${id}` })
            .attr(
              "aria-description",
              current ? labels.filterApplied : undefined,
            )
            .children(
              h.span.class(filterMenuClasses.field).children(field.label),
              current &&
                ListFilter(h, {
                  size: 16,
                  className: filterMenuClasses.appliedIcon,
                }),
            )
        : MenuTrigger(h, menu, {
            variant: "outline",
            size: "sm",
            class: filterToolbarClasses.edit,
          })
            .attr(
              "aria-label",
              `${labels.filterEdit}: ${field.label} — ${summary}`,
            )
            .attr("title", `${field.label}: ${summary}`)
            .children(
              field.label,
              h.span.class(filterToolbarClasses.summary).children(summary),
            );
      const popup = MenuPositioner(h, menu).children(
        MenuPopup(h, menu).children(
          !usesChoices &&
            open &&
            FilterEditor(h, {
              key: id,
              props: { field, current, labels, hideClear },
              onEmit: {
                Changed: ({ filter }) => onChange(id, filter),
                Cleared: () => undefined,
              },
            }),
          MenuList(h, menu).children(
            items.map(({ key, label, count }) => {
              const options = { value: key, closeOnClick: false };
              if (key === clearKey)
                return h.div
                  .key(key)
                  .children(
                    items.length > 1 && MenuSeparator(h, menu),
                    MenuItem(h, menu, options).children(
                      X(h, { size: 16 }),
                      label,
                    ),
                  );
              const part =
                kind === "boolean" ? MenuRadioItem : MenuCheckboxItem;
              return part(h, menu, options).children(
                label,
                count !== undefined &&
                  h.span
                    .class("ms-auto text-muted-foreground")
                    .children(String(count)),
              );
            }),
          ),
        ),
      );
      return h.div
        .class(parent ? undefined : "flex min-w-0")
        .children(trigger, popup);
    },
  });
};

const changeFilter = (id: string, filter: ColumnFilter | null) =>
  Message.SelectionChanged({ id, filter });

export const Filter = Html.component({
  ...filterOptions,
  props: propsSchema,
  slots: ["trigger"],
  reads: { localeConfig: krakstackLocaleRead },
}).make({
  ...filterBehaviours,
  view: (h, model) => {
    const {
      fields,
      filters,
      inMenubar,
      variant,
      hideLabelOnMobile,
      className,
    } = h.props;
    if (!fields.length) return h.div.attr("hidden", "");
    const locale = h.props.locale ?? h.reads.localeConfig?.locale;
    const labels = filterMessages(locale, h.props.labels);
    if (variant !== "bar") {
      const iconOnly = variant === "icon";
      const active = activeFieldFilters(fields, filters);
      const canClear = filters.length > 0;
      const triggerClass = cn(
        "relative",
        hideLabelOnMobile && "max-sm:size-9 max-sm:px-0",
        h.props.triggerClassName,
        className,
      );
      return Menu(h, {
        props: {
          open: model.open,
          modal: false,
          align: inMenubar || hideLabelOnMobile ? "end" : "start",
          locale,
          items: [
            ...fields.map(({ id, label }) => ({ value: `field:${id}`, label })),
            ...(canClear
              ? [{ value: clearKey, label: labels.filtersClear }]
              : []),
          ],
        },
        onEmit: {
          RequestedOpen: () => Message.Opened(),
          RequestedClose: () => Message.Closed(),
          Picked: ({ value }) =>
            value === clearKey ? Message.ClearAll() : undefined,
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined,
        },
        view: (menu) =>
          h.div.children(
            (inMenubar
              ? MenubarTrigger(h, menu, { class: triggerClass })
              : MenuTrigger(h, menu, {
                  class: triggerClass,
                  size: iconOnly ? "icon" : "default",
                })
            )
              .attr("aria-label", labels.filters)
              .attr("title", iconOnly ? labels.filters : undefined)
              .attr(
                "aria-description",
                active.length ? labels.filtersActive : undefined,
              )
              .children(
                h.props.customTrigger
                  ? h.slots.trigger
                  : [
                      ListFilter(h, { size: 16 }),
                      !iconOnly &&
                        h.span
                          .class(hideLabelOnMobile ? "hidden sm:inline" : "")
                          .children(labels.filters),
                    ],
                active.length > 0 &&
                  h.span
                    .attr("aria-hidden", "true")
                    .class(
                      "bg-primary ring-background pointer-events-none absolute -end-px -top-px size-2 rounded-full ring-2",
                    ),
              ),
            MenuPositioner(h, menu).children(
              MenuPopup(h, menu).children(
                h.div
                  .class(
                    "px-2 py-1.5 text-xs font-medium text-muted-foreground",
                  )
                  .children(labels.filters),
                MenuSeparator(h, menu),
                MenuList(h, menu).children(
                  fields.map((field) =>
                    fieldMenu(h, {
                      field,
                      current: active.find(({ id }) => id === field.id),
                      labels,
                      locale,
                      open: model.open && model.field === field.id,
                      parent: menu,
                      onChange: changeFilter,
                    }),
                  ),
                  canClear && [
                    MenuSeparator(h, menu),
                    MenuItem(h, menu, { value: clearKey }).children(
                      RotateCcw(h, { size: 16 }),
                      labels.filtersClear,
                    ),
                  ],
                ),
              ),
            ),
          ),
      });
    }
    const { applied, available } = filterToolbarFields(fields, filters);
    return h.div
      .attrs({ role: "group", "aria-label": labels.filters })
      .class(cn(filterToolbarClasses.root, className))
      .children(
        applied.map(({ field, filter }) =>
          ButtonGroup(h, {
            label: field.label,
            class: filterToolbarClasses.chip,
          })
            .key(field.id)
            .children(
              fieldMenu(h, {
                field,
                current: filter,
                labels,
                locale,
                open: !model.open && model.field === field.id,
                hideClear: true,
                onChange: changeFilter,
              }),
              Button(h, {
                size: "icon-sm",
                variant: "outline",
                onPress: changeFilter(field.id, null),
              })
                .attrs({
                  "aria-label": `${labels.filterRemove}: ${field.label}`,
                  title: `${labels.filterRemove}: ${field.label}`,
                })
                .children(X(h, { size: 16 })),
            ),
        ),
        Menu(h, {
          props: {
            open: model.open && available.length > 0,
            modal: false,
            align: "start",
            locale,
            items: available.map(({ id, label }) => ({
              value: `field:${id}`,
              label,
            })),
          },
          onEmit: {
            RequestedOpen: () => Message.Opened(),
            RequestedClose: () => Message.Closed(),
            Picked: () => undefined,
            Highlighted: () => undefined,
            RequestedQuery: () => undefined,
            Settled: () => undefined,
          },
          view: (menu) =>
            h.div.class("flex shrink-0").children(
              MenuTrigger(h, menu, {
                size: "icon-sm",
                disabled: !available.length,
              })
                .attrs({
                  "aria-label": labels.filterAdd,
                  title: labels.filterAdd,
                })
                .children(Plus(h, { size: 16 })),
              MenuPositioner(h, menu).children(
                MenuPopup(h, menu).children(
                  h.div
                    .class(
                      "px-2 py-1.5 text-xs font-medium text-muted-foreground",
                    )
                    .children(labels.filterAdd),
                  MenuList(h, menu).children(
                    available.map((field) =>
                      fieldMenu(h, {
                        field,
                        labels,
                        locale,
                        open: model.open && model.field === field.id,
                        parent: menu,
                        hideClear: true,
                        onChange: (id, filter) =>
                          filter
                            ? Message.SelectionAdded({ id, filter })
                            : undefined,
                      }),
                    ),
                  ),
                ),
              ),
            ),
        }),
      );
  },
});
