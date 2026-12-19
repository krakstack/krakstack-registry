import { Layer, ManagedRuntime } from "effect";
import { useEffect, useState } from "react";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";
import type { AssetLibraryRuntime } from "../../../library";
import { AssetTable } from "./.";
import { previewExamples } from "../index.preview";

const Example = ({
  example,
}: {
  example: (typeof previewExamples)[number];
}) => {
  const locale = getLocale();
  const [state, setState] = useState<
    { runtime: AssetLibraryRuntime } | { error: unknown }
  >();
  useEffect(() => {
    const demo = ManagedRuntime.make(example.layer);
    let active = true;
    void demo.context().then(
      (context) => {
        if (active) {
          setState({
            runtime: {
              layer: Layer.succeedContext(context),
              runPromise: demo.runPromise,
            },
          });
        }
      },
      (error) => {
        if (active) setState({ error });
      },
    );
    return () => {
      active = false;
      void demo.dispose();
    };
  }, [example]);
  if (state && "error" in state) throw state.error;
  const runtime = state?.runtime;
  const title =
    example.key === "empty"
      ? m.asset_table_preview_empty()
      : m.asset_table_preview_populated();
  return (
    <section aria-label={title} className="grid min-w-0 gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {runtime && (
        <AssetTable
          runtime={runtime}
          access={example.access}
          locale={locale}
          timeZone="UTC"
        />
      )}
    </section>
  );
};

export const Preview = () => (
  <div className="grid min-w-0 gap-6">
    <p className="text-muted-foreground text-sm">
      {m.asset_table_preview_actions_hint()}
    </p>
    {previewExamples.map((example) => (
      <Example key={example.key} example={example} />
    ))}
  </div>
);
