// @vitest-environment jsdom

import { expect, it } from "@effect/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach } from "vitest";
import { Filter, type FilterField } from "./react";
import type { ColumnFilter } from "./schema";

afterEach(cleanup);

it("adds a values filter and keeps its inline editor open for multiple selections", async () => {
  const fields: readonly FilterField[] = [
    {
      id: "topic",
      label: "Topic",
      kind: "values",
      options: [
        { value: "science", label: "Science" },
        { value: "history", label: "History" },
      ],
    },
  ];
  const Example = () => {
    const [filters, setFilters] = useState<readonly ColumnFilter[]>([]);
    return (
      <Filter
        variant="bar"
        fields={fields}
        filters={filters}
        onChange={(_, filter) => setFilters(filter ? [filter] : [])}
      />
    );
  };
  render(<Example />);
  fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Topic" }));
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: "Science" }),
  );

  fireEvent.click(
    await screen.findByRole("button", { name: "Edit filter: Topic — Science" }),
  );
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: "History" }),
  );
  expect(screen.queryByRole("menuitem", { name: "Clear" })).toBeNull();
  expect(
    screen
      .getByRole("menuitemcheckbox", { name: "History" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen.getByRole("button", {
      name: "Edit filter: Topic — Science, History",
    }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Remove filter: Topic" }));
  expect(
    screen.queryByRole("button", { name: "Remove filter: Topic" }),
  ).toBeNull();
});
