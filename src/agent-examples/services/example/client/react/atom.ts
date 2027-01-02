import { ExampleApiClient } from "../../../../api-client";
import { Effect, Function } from "effect";
import { AsyncResult, Atom, AtomRegistry, Reactivity } from "effect/reactivity";
import { RegistryContext } from "@effect/atom-react";
import { useContext } from "react";
import { applyExampleEdit } from "../edit";
import type { Example } from "../../schema";

export const examplesKey = (scopeKey: string) => [`examples:${scopeKey}`];
type Rows = readonly Example[];
type Projection = (get: Atom.AtomContext) => Rows;
const optimisticExamples = Atom.family((scopeKey: string) =>
  Atom.optimistic(
    ExampleApiClient.query("examples", "listExamples", {
      reactivityKeys: examplesKey(scopeKey),
    }).pipe(Atom.mapResult((rows): Projection => Function.constant(rows))),
  ),
);
export const allExamplesAtom = Atom.family((scopeKey: string) =>
  Atom.transform(optimisticExamples(scopeKey), (get, list) =>
    AsyncResult.map(get(list), (project) => project(get)),
  ),
);

// Atom.optimistic keeps the latest provisional value until all requests settle.
// Read each request's status so a rejection immediately removes just its edit.
const optimisticChange = <Input, A, E>(
  scopeKey: string,
  fn: Atom.AtomResultFn<Input, A, E>,
  apply: (rows: Rows, input: Input) => Rows,
) =>
  Atom.optimisticFn(optimisticExamples(scopeKey), {
    fn,
    reducer: (current, input) =>
      AsyncResult.map(current, (previous) => (get) => {
        const rows = previous(get);
        return AsyncResult.isFailure(get(fn)) ? rows : apply(rows, input);
      }),
  });
type Examples = ExampleApiClient["Service"]["examples"];
// A shared mutation atom would give overlapping callers the same HTTP result.
export const useExampleMutation = <Input, A, E>(
  make: (scopeKey: string) => Atom.AtomResultFn<Input, A, E>,
  scopeKey: string,
) => {
  const registry = useContext(RegistryContext);
  return (input: Input) => {
    const mutation = make(scopeKey);
    registry.set(mutation, input);
    return Effect.runPromiseExit(
      AtomRegistry.getResult(registry, mutation, { suspendOnWaiting: true }),
    );
  };
};

// The server assigns identity, ownership and timestamps. Refresh only on success.
export const createExampleAtom = (scopeKey: string) =>
  ExampleApiClient.runtime.fn<Parameters<Examples["createExample"]>[0]>()(
    (input) =>
      ExampleApiClient.use((client) =>
        Reactivity.mutation(
          client.examples.createExample(input),
          examplesKey(scopeKey),
        ),
      ),
  );

export const updateExampleAtom = (scopeKey: string) =>
  optimisticChange(
    scopeKey,
    ExampleApiClient.runtime.fn<Parameters<Examples["updateExample"]>[0]>()(
      (input) =>
        ExampleApiClient.use((client) => client.examples.updateExample(input)),
    ),
    (rows, { params, payload }) =>
      rows.map(applyExampleEdit(params.id, payload)),
  );
export const deleteExampleAtom = (scopeKey: string) =>
  optimisticChange(
    scopeKey,
    ExampleApiClient.runtime.fn<Parameters<Examples["deleteExample"]>[0]>()(
      (input) =>
        ExampleApiClient.use((client) => client.examples.deleteExample(input)),
    ),
    (rows, { params }) => rows.filter((row) => row.id !== params.id),
  );
