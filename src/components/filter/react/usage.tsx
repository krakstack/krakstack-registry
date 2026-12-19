import { useState } from "react";
import {
  Filter,
  type FilterProps,
  type FilterField,
} from "@krak-stack/registry/filter/react";
import type { ColumnFilter } from "@krak-stack/registry/filter/schema";

export const ListFilters = ({ fields }: { fields: readonly FilterField[] }) => {
  const [filters, setFilters] = useState<readonly ColumnFilter[]>([]);
  const onChange: FilterProps["onChange"] = (id, filter) =>
    setFilters((current) => [
      ...current.filter((item) => item.id !== id),
      ...(filter ? [filter] : []),
    ]);
  const props = { fields, filters, onChange };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Filter {...props} variant="button" onClear={() => setFilters([])} />
      <Filter {...props} variant="bar" />
    </div>
  );
};
