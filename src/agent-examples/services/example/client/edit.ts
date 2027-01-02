import type { Example, UpdateExample } from "../schema";

export const applyExampleEdit =
  (id: string, payload: typeof UpdateExample.Type) =>
  (row: Example): Example =>
    row.id !== id
      ? row
      : {
          ...row,
          name: payload.name ?? row.name,
          description:
            payload.description === undefined
              ? row.description
              : payload.description,
          active: payload.active ?? row.active,
        };
