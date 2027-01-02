import { Layer, Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import { ExampleApi } from "../../../../api";
import { ExampleApiClient } from "../../../../api-client";
import { CreateExample, ExampleIdParams, UpdateExample } from "../../schema";
import { applyExampleEdit } from "../edit";

const target = {
  api: ExampleApi,
  client: ExampleApiClient,
  group: "examples",
} as const;

export const ExampleScope = Schema.Struct({
  scopeKey: Schema.NonEmptyString,
}).annotate({ identifier: "ExampleClientScope" });

export class ListExamples extends UiHttpApi.QueryService<ListExamples>()(
  "Example/List",
  {
    ...target,
    endpoint: "listExamples",
    args: ExampleScope,
    request: () => ({}),
    staleTime: 0,
  },
) {}

const exampleArgs = Schema.Struct({
  ...ExampleScope.fields,
  ...ExampleIdParams.fields,
});

export class ExampleDetail extends UiHttpApi.QueryService<ExampleDetail>()(
  "Example/Detail",
  {
    ...target,
    endpoint: "getExample",
    args: exampleArgs,
    request: ({ id }) => ({ params: { id } }),
    staleTime: "30 seconds",
  },
) {}

export class SaveExample extends UiHttpApi.CommandService<SaveExample>()(
  "Example/Save",
  {
    ...target,
    endpoint: "createExample",
    args: ExampleScope.mapFields((fields) => ({
      ...fields,
      payload: CreateExample,
    })).annotate({ identifier: "SaveExampleArgs" }),
    request: ({ payload }) => ({ payload }),
    // The server assigns the ID, owner and timestamps.
    invalidates: ({ scopeKey }) => [ListExamples.entry({ scopeKey })],
    writes: (row, { scopeKey }) => [
      ExampleDetail.set({ scopeKey, id: row.id }, row),
    ],
  },
) {}

export class EditExample extends UiHttpApi.CommandService<EditExample>()(
  "Example/Edit",
  {
    ...target,
    endpoint: "updateExample",
    args: { ...exampleArgs.fields, payload: UpdateExample },
    request: ({ id, payload }) => ({ params: { id }, payload }),
    mode: "queue",
    runGroup: ["scopeKey", "id"],
    optimistic: ({ scopeKey, id, payload }) => {
      const apply = applyExampleEdit(id, payload);
      return [
        ListExamples.patch({ scopeKey }, (rows) => rows.map(apply)),
        ExampleDetail.patch({ scopeKey, id }, apply),
      ];
    },
    writes: (row, { scopeKey, id }) => [
      ExampleDetail.set({ scopeKey, id }, row),
    ],
  },
) {}

export class DeleteExample extends UiHttpApi.CommandService<DeleteExample>()(
  "Example/Delete",
  {
    ...target,
    endpoint: "deleteExample",
    args: exampleArgs,
    request: ({ id }) => ({ params: { id } }),
    optimistic: ({ scopeKey, id }) => [
      ListExamples.patch({ scopeKey }, (rows) =>
        rows.filter((row) => row.id !== id),
      ),
    ],
    invalidates: (args) => [ExampleDetail.entry(args)],
  },
) {}

export const examplesBrowserLayer = (baseUrl?: string) =>
  Layer.mergeAll(
    ListExamples.layer,
    ExampleDetail.layer,
    SaveExample.layer,
    EditExample.layer,
    DeleteExample.layer,
  ).pipe(Layer.provide(ExampleApiClient.layer(baseUrl)));
