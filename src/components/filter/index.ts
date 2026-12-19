import { Option, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import {
  ColumnFilter,
  TextFilterOperator,
  FilterPropsSchema,
  FilterDraftSchema,
  FilterField,
  type FilterLabels,
  type FilterProps,
} from "./schema";

type ToolbarLabels = Required<
  Pick<FilterLabels, "filterAdd" | "filterEdit" | "filterRemove">
>;

const defaultFilterMessages = (locale = "en"): FilterLabels & ToolbarLabels =>
  locale.toLowerCase().startsWith("fr")
    ? {
        filters: "Filtres",
        filtersClear: "Tout effacer",
        filterApplied: "Filtre appliqué",
        filtersActive: "Filtres actifs",
        filterAdd: "Ajouter un filtre",
        filterEdit: "Modifier le filtre",
        filterRemove: "Supprimer le filtre",
        filter: "Rechercher",
        filterOperator: "Opérateur",
        filterContains: "Contient",
        filterEquals: "Est égal à",
        filterStartsWith: "Commence par",
        filterEndsWith: "Se termine par",
        filterValue: "Valeur",
        filterMin: "Minimum",
        filterMax: "Maximum",
        filterFrom: "Du",
        filterTo: "Au",
        filterTrue: "Oui",
        filterFalse: "Non",
        filterApply: "Appliquer",
        filterClear: "Effacer",
        filterInvalid: "Saisissez un filtre valide.",
        empty: "Aucune option",
      }
    : {
        filters: "Filters",
        filtersClear: "Clear all",
        filterApplied: "Filter applied",
        filtersActive: "Filters active",
        filterAdd: "Add filter",
        filterEdit: "Edit filter",
        filterRemove: "Remove filter",
        filter: "Search",
        filterOperator: "Operator",
        filterContains: "Contains",
        filterEquals: "Equals",
        filterStartsWith: "Starts with",
        filterEndsWith: "Ends with",
        filterValue: "Value",
        filterMin: "Minimum",
        filterMax: "Maximum",
        filterFrom: "From",
        filterTo: "To",
        filterTrue: "Yes",
        filterFalse: "No",
        filterApply: "Apply",
        filterClear: "Clear",
        filterInvalid: "Enter a valid filter.",
        empty: "No options",
      };

export const filterMessages = (
  locale?: string,
  labels?: Partial<FilterLabels>,
) => {
  const defaults = defaultFilterMessages(locale);
  return {
    ...defaults,
    ...labels,
    filtersClear:
      labels?.filtersClear ?? labels?.reset ?? defaults.filtersClear,
  };
};

export const filterDraft = (
  id: string,
  current?: ColumnFilter,
): typeof FilterDraftSchema.Type => ({
  id,
  primary:
    current?.kind === "text" || current?.kind === "boolean"
      ? String(current.value)
      : current?.kind === "number"
        ? String(current.min ?? "")
        : current?.kind === "date"
          ? (current.from ?? "")
          : "",
  secondary:
    current?.kind === "number"
      ? String(current.max ?? "")
      : current?.kind === "date"
        ? (current.to ?? "")
        : "",
  operator: current?.kind === "text" ? current.operator : "contains",
  values: current?.kind === "values" ? current.values : [],
});

export const activeFieldFilters = (
  fields: readonly FilterField[],
  filters: readonly ColumnFilter[],
) =>
  filters.filter(({ id, kind }) =>
    fields.some((field) => field.id === id && field.kind === kind),
  );

export const filterOperators = (labels: FilterLabels) =>
  [
    { value: "contains", label: labels.filterContains },
    { value: "equals", label: labels.filterEquals },
    { value: "startsWith", label: labels.filterStartsWith },
    { value: "endsWith", label: labels.filterEndsWith },
  ] as const;

export const filterToolbarFields = (
  fields: readonly FilterField[],
  filters: readonly ColumnFilter[],
) => {
  const active = activeFieldFilters(fields, filters);
  return {
    applied: fields.flatMap((field) => {
      const filter = active.find(({ id }) => id === field.id);
      return filter ? [{ field, filter }] : [];
    }),
    available: fields.filter(
      (field) => !active.some(({ id }) => id === field.id),
    ),
  };
};

export const filterSummary = (
  field: FilterField,
  filter: ColumnFilter,
  labels: FilterLabels,
): string => {
  switch (filter.kind) {
    case "text":
      return `${filterOperators(labels).find(({ value }) => value === filter.operator)?.label} ${filter.value}`;
    case "number":
      return filterRangeSummary(
        filter.min,
        filter.max,
        labels.filterMin,
        labels.filterMax,
      );
    case "date":
      return filterRangeSummary(
        filter.from,
        filter.to,
        labels.filterFrom,
        labels.filterTo,
      );
    case "boolean":
      return filter.value
        ? (field.trueLabel ?? labels.filterTrue)
        : (field.falseLabel ?? labels.filterFalse);
    case "values":
      return filter.values
        .map(
          (value) =>
            field.options?.find((option) => option.value === value)?.label ??
            value,
        )
        .join(", ");
  }
};

const filterRangeSummary = (
  start: string | number | undefined,
  end: string | number | undefined,
  startLabel: string,
  endLabel: string,
) =>
  start === undefined
    ? `${endLabel}: ${end}`
    : end === undefined
      ? `${startLabel}: ${start}`
      : `${start} – ${end}`;

const decodeFilter = Schema.decodeUnknownOption(ColumnFilter);
const decodeBound = Schema.decodeOption(Schema.FiniteFromString);

export const parseFilterDraft = (
  kind: ColumnFilter["kind"],
  { id, primary, secondary, operator, values }: typeof FilterDraftSchema.Type,
): Option.Option<ColumnFilter> => {
  switch (kind) {
    case "number": {
      const min = primary.trim()
        ? decodeBound(primary)
        : Option.some(undefined);
      const max = secondary.trim()
        ? decodeBound(secondary)
        : Option.some(undefined);
      return Option.isNone(min) || Option.isNone(max)
        ? Option.none()
        : decodeFilter({ id, kind, min: min.value, max: max.value });
    }
    case "boolean":
      return decodeFilter({
        id,
        kind,
        value:
          primary === "true" ? true : primary === "false" ? false : undefined,
      });
    case "values":
      return decodeFilter({ id, kind, values });
    case "date":
      return decodeFilter({
        id,
        kind,
        from: primary || undefined,
        to: secondary || undefined,
      });
    case "text":
      return decodeFilter({ id, kind, operator, value: primary.trim() });
  }
};

export const FilterEvents = UiSchema.TaggedEnum({
  Changed: { id: Schema.String, filter: Schema.NullOr(ColumnFilter) },
  Cleared: {},
}).annotate({ identifier: "FilterEvents" });

export const FilterMessage = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  FieldOpened: { id: Schema.String },
  FieldClosed: { id: Schema.String },
  EditOpened: { id: Schema.String },
  VariantChanged: {},
  SelectionChanged: { id: Schema.String, filter: Schema.NullOr(ColumnFilter) },
  SelectionAdded: { id: Schema.String, filter: ColumnFilter },
  ClearAll: {},
}).annotate({ identifier: "FilterMessage" });

export const filterOptions = {
  name: "Filter",
  props: FilterPropsSchema,
  model: Schema.Struct({
    open: Schema.Boolean,
    field: Schema.NullOr(Schema.String),
  }),
  message: FilterMessage,
  events: FilterEvents,
  restore: false,
} as const;

type FilterModel = typeof filterOptions.model.Type;
type FilterMsg = typeof FilterMessage.Type;
type FilterEvent = typeof FilterEvents.Type;
const updateFilter: (
  $: Component.Update<
    FilterModel,
    FilterMsg,
    FilterEvent,
    typeof FilterPropsSchema.Type
  >,
  message: FilterMsg,
) => FilterModel | Component.Step<FilterModel, FilterMsg, FilterEvent> =
  Component.define(filterOptions).update({
    Opened: ($) => $.evolve({ open: true }),
    Closed: ($) =>
      $.model.open ? $.evolve({ open: false, field: null }) : $.model,
    FieldOpened: ($, { id }) => $.evolve({ field: id }),
    FieldClosed: ($, { id }) =>
      $.model.field === id ? $.evolve({ field: null }) : $.model,
    EditOpened: ($, { id }) => $.evolve({ open: false, field: id }),
    VariantChanged: ($) => $.evolve({ open: false, field: null }),
    SelectionChanged: ($, { id, filter }) =>
      $.evolve(
        !filter && !$.model.open && $.model.field === id ? { field: null } : {},
      ).emit(FilterEvents.Changed({ id, filter })),
    SelectionAdded: ($, { id, filter }) =>
      $.evolve({ open: false, field: null }).emit(
        FilterEvents.Changed({ id, filter }),
      ),
    ClearAll: ($) =>
      $.evolve({ open: false, field: null }).emit(FilterEvents.Cleared()),
  });

export const filterBehaviours = {
  init: () => ({ open: false, field: null }),
  update: updateFilter,
  onPropsChange: (props: FilterProps, previous: FilterProps) =>
    (props.variant === "bar") !== (previous.variant === "bar")
      ? FilterMessage.VariantChanged()
      : undefined,
};

export const FilterEditorMessage = UiSchema.TaggedEnum({
  InputChanged: {
    field: Schema.Literals(["primary", "secondary"]),
    value: Schema.String,
  },
  OperatorChanged: { operator: TextFilterOperator },
  OperatorMenuChanged: { open: Schema.Boolean },
  Applied: {},
  Cleared: {},
}).annotate({ identifier: "FilterEditorMessage" });

export const filterEditorOptions = {
  name: "FilterEditor",
  props: Schema.Struct({
    labels: FilterPropsSchema.fields.labels,
    locale: FilterPropsSchema.fields.locale,
    field: FilterField,
    current: Schema.optional(ColumnFilter),
    hideClear: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({
    draft: FilterDraftSchema,
    invalid: Schema.Boolean,
    operatorOpen: Schema.Boolean,
  }),
  message: FilterEditorMessage,
  events: FilterEvents,
  restore: false,
} as const;

type FilterEditorModel = typeof filterEditorOptions.model.Type;
type FilterEditorMsg = typeof FilterEditorMessage.Type;
const updateFilterEditor: (
  $: Component.Update<
    FilterEditorModel,
    FilterEditorMsg,
    FilterEvent,
    typeof filterEditorOptions.props.Type
  >,
  message: FilterEditorMsg,
) =>
  | FilterEditorModel
  | Component.Step<FilterEditorModel, FilterEditorMsg, FilterEvent> =
  Component.define(filterEditorOptions).update({
    InputChanged: ($, { field, value }) =>
      $.evolve({ draft: { ...$.model.draft, [field]: value }, invalid: false }),
    OperatorChanged: ($, { operator }) =>
      $.evolve({
        draft: { ...$.model.draft, operator },
        invalid: false,
        operatorOpen: false,
      }),
    OperatorMenuChanged: ($, { open }) => $.evolve({ operatorOpen: open }),
    Applied: ($) => {
      const { draft } = $.model;
      const filter = parseFilterDraft($.props.field.kind, draft);
      return Option.isSome(filter)
        ? $.evolve({ invalid: false }).emit(
            FilterEvents.Changed({ id: draft.id, filter: filter.value }),
          )
        : $.evolve({ invalid: true });
    },
    Cleared: ($) => {
      const { draft } = $.model;
      return $.evolve({
        draft: { ...draft, primary: "", secondary: "" },
        invalid: false,
      }).emit(FilterEvents.Changed({ id: draft.id, filter: null }));
    },
  });

export const filterEditorBehaviours = {
  init: Component.define(filterEditorOptions).init(
    ({ props: { field, current } }) => ({
      draft: filterDraft(field.id, current),
      invalid: false,
      operatorOpen: false,
    }),
  ),
  update: updateFilterEditor,
};

export const toggleFilterValue = (
  id: string,
  values: readonly string[],
  value: string,
): ColumnFilter | null => {
  const next = values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
  return Option.getOrNull(decodeFilter({ id, kind: "values", values: next }));
};

export type FilterChoice = {
  readonly key: string;
  readonly label: string;
  readonly checked?: boolean;
  readonly count?: number | undefined;
  readonly filter: ColumnFilter | null;
};

export const filterChoices = (
  field: FilterField,
  current: ColumnFilter | undefined,
  labels: Pick<FilterLabels, "filterTrue" | "filterFalse">,
): readonly FilterChoice[] => {
  const { id, kind } = field;
  if (kind === "boolean") {
    return [true, false].map((value) => ({
      key: String(value),
      label: value
        ? (field.trueLabel ?? labels.filterTrue)
        : (field.falseLabel ?? labels.filterFalse),
      checked: current?.kind === "boolean" && current.value === value,
      filter: { id, kind, value },
    }));
  }
  const selected: readonly string[] =
    current?.kind === "values" ? current.values : [];
  return (field.options ?? []).map(({ value, label, count }) => ({
    key: `option:${value}`,
    label,
    count,
    checked: selected.includes(value),
    filter: toggleFilterValue(id, selected, value),
  }));
};
