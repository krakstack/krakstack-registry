import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "@/components/effectcn/button";
import * as m from "@/paraglide/messages";
import {
  DeleteExample,
  EditExample,
  ExampleScope,
  ListExamples,
} from "../index";
import { ExampleIdParams } from "../../../schema";

const Message = UiSchema.TaggedEnum({
  Retry: {},
  Toggle: { ...ExampleIdParams.fields, active: Schema.Boolean },
  Delete: ExampleIdParams.fields,
  Failed: {},
});
const outcome = Command.match({
  onSuccess: () => Component.noop,
  onFailure: () => Message.Failed(),
});
const Retry = Command.make("Example/Retry", { args: ExampleScope }, (scope) =>
  ListExamples.invalidate(scope).pipe(Effect.as(Component.noop)),
);

const options = {
  name: "ExampleTable",
  props: ExampleScope,
  model: Schema.Struct({ failed: Schema.Boolean }).annotate({
    identifier: "ExampleTableModel",
  }),
  message: Message,
  queries: {
    examples: {
      query: ListExamples,
      args: ({ props }: { props: typeof ExampleScope.Type }) => props,
      dropPrevious: true,
      restore: false,
    },
  },
  restore: false,
} as const;

const Table = Html.component(options);
export const ExampleTable = Table.make({
  init: () => ({ failed: false }),
  update: Table.update({
    Retry: ($) => $.run(Retry.make($.props)),
    Toggle: ($, { id, active }) =>
      $.evolve({ failed: false }).run(
        EditExample.make({
          scopeKey: $.props.scopeKey,
          id,
          payload: { active },
        }).pipe(outcome),
      ),
    Delete: ($, { id }) =>
      $.evolve({ failed: false }).run(
        DeleteExample.make({ scopeKey: $.props.scopeKey, id }).pipe(outcome),
      ),
    Failed: ($) => $.evolve({ failed: true }),
  }),
  view: (h, model) => {
    const result = h.queries.examples;
    if (AsyncResult.isInitial(result)) {
      return h.p.attr("role", "status").children(m.agent_example_loading());
    }
    if (AsyncResult.isFailure(result)) {
      return h.div.children(
        h.p.attr("role", "alert").children(m.agent_example_load_failed()),
        Button(h, { onPress: Message.Retry() }).children(
          m.agent_example_retry(),
        ),
      );
    }
    return h.div.children(
      model.failed &&
        h.p.attr("role", "alert").children(m.agent_example_action_failed()),
      result.value.length === 0
        ? h.p.children(m.agent_example_empty())
        : h.table.class("w-full text-left").children(
            h.thead.children(
              h.tr.children(
                h.th.attr("scope", "col").children(m.agent_example_name()),
                h.th.attr("scope", "col").children(m.agent_example_status()),
                h.th.attr("scope", "col").children(m.agent_example_delete()),
              ),
            ),
            h.tbody.children(
              result.value.map((example) =>
                h.tr.key(example.id).children(
                  h.td.children(example.name),
                  h.td.children(
                    Button(h, {
                      onPress: Message.Toggle({
                        id: example.id,
                        active: !example.active,
                      }),
                    })
                      .attr(
                        "aria-label",
                        `${m.agent_example_toggle()}: ${example.name}`,
                      )
                      .attr("aria-pressed", example.active ? "true" : "false")
                      .children(
                        example.active
                          ? m.agent_example_active()
                          : m.agent_example_inactive(),
                      ),
                  ),
                  h.td.children(
                    Button(h, { onPress: Message.Delete({ id: example.id }) })
                      .attr(
                        "aria-label",
                        `${m.agent_example_delete()}: ${example.name}`,
                      )
                      .children(m.agent_example_delete()),
                  ),
                ),
              ),
            ),
          ),
    );
  },
});
