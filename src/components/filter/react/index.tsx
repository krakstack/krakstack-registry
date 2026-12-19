import { useId, useState, type ReactElement } from "react";
import { ListFilter, Plus, RotateCcw, X } from "lucide-react";
import { Schema } from "effect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useKrakstackLocale } from "@/components/ui/krakstack-provider";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MenubarTrigger } from "@/components/ui/menubar";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { React } from "@/lib/effect-ui-adapter/react";
import { cn } from "@/lib/utils";
import {
  FilterEditorMessage as Message,
  filterEditorBehaviours,
  filterEditorOptions,
  filterMessages,
  toggleFilterValue,
  activeFieldFilters,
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
  type FilterProps as FilterOptions,
  type FilterLabels,
} from "../schema";

export { FilterSchema } from "../schema";
export type { FilterField, FilterLabels } from "../schema";
type SharedFilterProps = FilterOptions & {
  trigger?: ReactElement;
  classes?: Classes;
  onChange: (id: string, filter: ColumnFilter | null) => void;
};

type MenuFilterProps = SharedFilterProps & {
  variant?: "button" | "icon";
  onClear: () => void;
};

export type FilterProps =
  | MenuFilterProps
  | (SharedFilterProps & { variant: "bar"; onClear?: () => void });

type Classes = Partial<
  Record<
    | "trigger"
    | "content"
    | "subContent"
    | "label"
    | "item"
    | "separator"
    | "subTrigger"
    | "input"
    | "select",
    string | undefined
  >
>;
type EditorProps = typeof filterEditorOptions.props.Type;

const EditorModel = React.component(filterEditorOptions).make(
  filterEditorBehaviours,
);
const isOperator = Schema.is(TextFilterOperator);

const DraftEditor = ({
  onChange,
  classes,
  labels,
  ...props
}: EditorProps & {
  labels: FilterLabels;
  classes?: Classes | undefined;
  onChange: (filter: ColumnFilter | null) => void;
}) => {
  const inputId = useId();
  const {
    model: { draft, invalid },
    send,
  } = React.useView(EditorModel, props, {
    onEmit: (event) => {
      if (event._tag === "Changed") onChange(event.filter);
    },
  });
  const { kind } = props.field;
  const type = kind === "date" || kind === "number" ? kind : "text";
  const operators = filterOperators(labels);
  const input = (field: "primary" | "secondary", label: string) => (
    <Field
      className={filterEditorClasses.field}
      data-invalid={invalid || undefined}
    >
      <FieldLabel htmlFor={`${inputId}-${field}`}>{label}</FieldLabel>
      <Input
        data-table-slot="input"
        className={classes?.input}
        id={`${inputId}-${field}`}
        type={type}
        step={type === "number" ? "any" : undefined}
        value={draft[field]}
        aria-invalid={invalid || undefined}
        onChange={(event) =>
          send(Message.InputChanged({ field, value: event.target.value }))
        }
      />
    </Field>
  );
  return (
    <form
      className={cn("flex flex-col", filterEditorClasses.spacing)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        send(Message.Applied());
      }}
    >
      <FieldGroup className="gap-2">
        {kind === "text" && (
          <Field className={filterEditorClasses.field}>
            <FieldLabel htmlFor={`${inputId}-operator`}>
              {labels.filterOperator}
            </FieldLabel>
            <Select
              items={operators}
              value={draft.operator}
              onValueChange={(operator) => {
                if (isOperator(operator))
                  send(Message.OperatorChanged({ operator }));
              }}
            >
              <SelectTrigger
                id={`${inputId}-operator`}
                size="sm"
                className="w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent
                data-table-slot="select-popup"
                className={classes?.select}
              >
                <SelectGroup>
                  {operators.map(({ value, label }) => (
                    <SelectItem
                      key={value}
                      value={value}
                      className="min-h-6.5 py-0.5 text-xs leading-snug"
                    >
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        )}
        {input(
          "primary",
          kind === "text"
            ? labels.filterValue
            : kind === "date"
              ? labels.filterFrom
              : labels.filterMin,
        )}
        {kind !== "text" &&
          input(
            "secondary",
            kind === "date" ? labels.filterTo : labels.filterMax,
          )}
      </FieldGroup>
      {invalid && (
        <div role="alert" className={filterEditorClasses.alert}>
          {labels.filterInvalid}
        </div>
      )}
      <div className={filterEditorClasses.actions}>
        <Button type="submit" size="sm" className={filterEditorClasses.action}>
          {labels.filterApply}
        </Button>
        {props.current && !props.hideClear && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={filterEditorClasses.action}
            onClick={() => send(Message.Cleared())}
          >
            <X aria-hidden="true" /> {labels.filterClear}
          </Button>
        )}
      </div>
    </form>
  );
};

export const FilterEditor = ({
  field,
  current,
  hideClear,
  classes,
  labels,
  onChange,
}: EditorProps & {
  labels: FilterLabels;
  classes?: Classes | undefined;
  onChange: (filter: ColumnFilter | null) => void;
}) => {
  const [search, setSearch] = useState("");
  if (field.kind !== "boolean" && field.kind !== "values") {
    return (
      <DraftEditor
        {...{ field, current, labels, classes, onChange }}
        hideClear={hideClear ?? false}
      />
    );
  }
  const values: readonly string[] =
    current?.kind === "values" ? current.values : [];
  const options = field.options ?? [];
  const visible = options.filter(({ label }) =>
    label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <DropdownMenuGroup>
      {field.kind === "boolean" ? (
        <DropdownMenuRadioGroup
          value={current?.kind === "boolean" ? String(current.value) : ""}
          onValueChange={(value) =>
            onChange({ id: field.id, kind: "boolean", value: value === "true" })
          }
        >
          <DropdownMenuRadioItem
            value="true"
            className={classes?.item}
            closeOnClick={false}
          >
            {field.trueLabel ?? labels.filterTrue}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem
            value="false"
            className={classes?.item}
            closeOnClick={false}
          >
            {field.falseLabel ?? labels.filterFalse}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      ) : (
        <>
          {options.length > 8 && (
            <div className="p-1">
              <Input
                data-table-slot="input"
                className={classes?.input}
                aria-label={labels.filter}
                placeholder={labels.filter}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") event.stopPropagation();
                }}
              />
            </div>
          )}
          {visible.map(({ value, label, count }) => (
            <DropdownMenuCheckboxItem
              key={value}
              className={classes?.item}
              checked={values.includes(value)}
              closeOnClick={false}
              onCheckedChange={() =>
                onChange(toggleFilterValue(field.id, values, value))
              }
            >
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {count !== undefined && (
                <Badge variant="secondary">{count}</Badge>
              )}
            </DropdownMenuCheckboxItem>
          ))}
          {!visible.length && (
            <div className="text-muted-foreground px-2 py-1.5 text-sm">
              {labels.empty}
            </div>
          )}
        </>
      )}
      {current && !hideClear && (
        <>
          <DropdownMenuSeparator className={classes?.separator} />
          <DropdownMenuItem
            className={classes?.item}
            closeOnClick={false}
            onClick={() => onChange(null)}
          >
            <X aria-hidden="true" /> {labels.filterClear}
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuGroup>
  );
};

const FilterSubmenu = ({
  field,
  current,
  hideClear,
  labels,
  classes,
  onChange,
}: Parameters<typeof FilterEditor>[0]) => (
  <DropdownMenuSub>
    <DropdownMenuSubTrigger
      data-table-slot="submenu-trigger"
      className={classes?.subTrigger}
      aria-description={current ? labels.filterApplied : undefined}
    >
      <span className={filterMenuClasses.field}>{field.label}</span>
      {current && (
        <ListFilter
          aria-hidden="true"
          className={filterMenuClasses.appliedIcon}
        />
      )}
    </DropdownMenuSubTrigger>
    <DropdownMenuSubContent
      data-table-slot="submenu"
      className={cn("w-80 max-w-[calc(100vw-2rem)]", classes?.subContent)}
    >
      <FilterEditor
        {...{ field, current, labels, classes, onChange }}
        hideClear={hideClear ?? false}
      />
    </DropdownMenuSubContent>
  </DropdownMenuSub>
);

const FilterMenu = ({
  classes,
  trigger,
  onChange,
  onClear,
  ...props
}: MenuFilterProps) => {
  const locale = useKrakstackLocale(props.locale);
  const labels = filterMessages(locale, props.labels);
  if (!props.fields.length) return null;
  const iconOnly = props.variant === "icon";
  const active = activeFieldFilters(props.fields, props.filters);
  const triggerProps = {
    "data-table-slot": "menu-trigger",
    "aria-label": trigger ? undefined : labels.filters,
    "aria-description": active.length ? labels.filtersActive : undefined,
    title: !trigger && iconOnly ? labels.filters : undefined,
    className: cn(
      "relative",
      !trigger && props.hideLabelOnMobile && "max-sm:size-9 max-sm:px-0",
      classes?.trigger,
      props.className,
    ),
  };
  const triggerContent = (
    <>
      <ListFilter aria-hidden="true" size={16} />
      {!iconOnly && (
        <span
          className={
            props.inMenubar || props.hideLabelOnMobile
              ? "hidden sm:inline"
              : undefined
          }
        >
          {labels.filters}
        </span>
      )}
      {active.length > 0 && (
        <span
          aria-hidden="true"
          className="bg-primary ring-background pointer-events-none absolute -end-px -top-px size-2 rounded-full ring-2"
        />
      )}
    </>
  );
  return (
    <DropdownMenu modal={false}>
      {props.inMenubar ? (
        <MenubarTrigger {...triggerProps} render={trigger}>
          {trigger ? undefined : triggerContent}
        </MenubarTrigger>
      ) : (
        <DropdownMenuTrigger
          {...triggerProps}
          render={
            trigger ?? (
              <Button variant="outline" size={iconOnly ? "icon" : "default"} />
            )
          }
        >
          {trigger ? undefined : triggerContent}
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent
        data-table-slot="menu"
        align={props.inMenubar || props.hideLabelOnMobile ? "end" : "start"}
        className={cn("w-80 max-w-[calc(100vw-2rem)]", classes?.content)}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel
            data-table-slot="menu-label"
            className={classes?.label}
          >
            {labels.filters}
          </DropdownMenuLabel>
          <DropdownMenuSeparator
            data-table-slot="menu-separator"
            className={classes?.separator}
          />
          {props.fields.map((field) => (
            <FilterSubmenu
              key={field.id}
              field={field}
              current={active.find(({ id }) => id === field.id)}
              {...{ labels, classes }}
              onChange={(filter) => onChange(field.id, filter)}
            />
          ))}
          {props.filters.length > 0 && (
            <>
              <DropdownMenuSeparator
                data-table-slot="menu-separator"
                className={classes?.separator}
              />
              <DropdownMenuItem
                data-table-slot="menu-item"
                className={classes?.item}
                onClick={onClear}
              >
                <RotateCcw aria-hidden="true" /> {labels.filtersClear}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const InlineFilters = ({
  fields,
  filters,
  className,
  onChange,
  ...props
}: SharedFilterProps) => {
  const locale = useKrakstackLocale(props.locale);
  const labels = filterMessages(locale, props.labels);
  const [adding, setAdding] = useState(false);
  if (!fields.length) return null;
  const { applied, available } = filterToolbarFields(fields, filters);
  return (
    <div
      role="group"
      aria-label={labels.filters}
      className={cn(filterToolbarClasses.root, className)}
    >
      {applied.map(({ field, filter }) => {
        const summary = filterSummary(field, filter, labels);
        return (
          <ButtonGroup
            key={field.id}
            aria-label={field.label}
            className={filterToolbarClasses.chip}
          >
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                aria-label={`${labels.filterEdit}: ${field.label} — ${summary}`}
                title={`${field.label}: ${summary}`}
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className={filterToolbarClasses.edit}
                  />
                }
              >
                {field.label}
                <span className={filterToolbarClasses.summary}>{summary}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-72 max-w-[calc(100vw-2rem)]"
              >
                <FilterEditor
                  field={field}
                  current={filter}
                  labels={labels}
                  hideClear
                  onChange={(next) => onChange(field.id, next)}
                />
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={`${labels.filterRemove}: ${field.label}`}
              title={`${labels.filterRemove}: ${field.label}`}
              onClick={() => onChange(field.id, null)}
            >
              <X aria-hidden="true" />
            </Button>
          </ButtonGroup>
        );
      })}
      <DropdownMenu
        modal={false}
        open={adding && available.length > 0}
        onOpenChange={setAdding}
      >
        <DropdownMenuTrigger
          aria-label={labels.filterAdd}
          title={labels.filterAdd}
          disabled={!available.length}
          render={<Button variant="outline" size="icon-sm" />}
        >
          <Plus aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{labels.filterAdd}</DropdownMenuLabel>
            {available.map((field) => (
              <FilterSubmenu
                key={field.id}
                field={field}
                labels={labels}
                hideClear
                onChange={(filter) => {
                  if (!filter) return;
                  setAdding(false);
                  onChange(field.id, filter);
                }}
              />
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export const Filter = (props: FilterProps) =>
  props.variant === "bar" ? (
    <InlineFilters {...props} />
  ) : (
    <FilterMenu {...props} />
  );
