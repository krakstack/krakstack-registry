import { useState } from "react";
import { getLocale } from "@/paraglide/runtime";
import {
  initialPreviewFilters,
  filterPreviewClasses,
  filterPreviewExamples,
  previewFields,
  updatePreviewFilters,
} from "../index.preview";
import { Filter, type FilterProps } from "./index";
import { cn } from "@/lib/utils";

const Example = ({
  variant,
}: {
  variant: NonNullable<FilterProps["variant"]>;
}) => {
  const [filters, setFilters] = useState(
    variant === "icon" ? [] : initialPreviewFilters,
  );
  const locale = getLocale();
  const props = { fields: previewFields(locale), filters, locale };
  const onChange: FilterProps["onChange"] = (id, filter) =>
    setFilters((current) => updatePreviewFilters(current, id, filter));
  const button = (
    <Filter
      {...props}
      variant={variant === "icon" ? "icon" : "button"}
      onChange={onChange}
      onClear={() => setFilters([])}
    />
  );
  return variant === "bar" ? (
    <div className={filterPreviewClasses.combined}>
      {button}
      {filters.length > 0 && (
        <Filter
          {...props}
          variant="bar"
          className={filterPreviewClasses.bar}
          onChange={onChange}
        />
      )}
    </div>
  ) : (
    button
  );
};

export const Preview = () => (
  <div className="flex flex-wrap items-start gap-8">
    {filterPreviewExamples(getLocale()).map(({ label, variant }) => (
      <section
        key={variant}
        className={cn(
          "grid min-w-0 justify-items-start gap-2",
          variant === "bar" && "basis-full",
        )}
      >
        <p className="text-muted-foreground text-sm">{label}</p>
        <Example variant={variant} />
      </section>
    ))}
  </div>
);
