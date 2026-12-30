import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { Check as node } from "lucide";
import { DataTableRowSchema } from "@/components/data-table/schema";
import { SidebarHtmlNavItem } from "@/components/sidebar-layout/html";
import { Check } from "@/lib/lucide-effect";

it("round-trips sidebar renderers and raw nodes through MessageLog JSON", () => {
  const codec = Schema.toCodecJson(SidebarHtmlNavItem);
  const item = { label: "Done", href: "/" };
  const roundTrip = (icon: typeof Check | typeof node) =>
    Schema.decodeSync(codec)(Schema.encodeSync(codec)({ ...item, icon })).icon;
  expect(roundTrip(node)).toEqual(node);
  expect(roundTrip(Check)).toBeTypeOf("function");
  expect(roundTrip(Check)).toHaveProperty("iconNode", node);
});

it("preserves DataTable action icons through MessageLog JSON", () => {
  const codec = Schema.toCodecJson(DataTableRowSchema);
  const json = Schema.encodeSync(codec)({
    id: "1",
    label: "Row",
    cells: {},
    actions: [{ id: "done", name: "Done", icon: Check }],
  });
  const action = Schema.decodeSync(codec)(json).actions?.[0];
  expect(action?.icon).toBeTypeOf("function");
  expect(action?.icon).toHaveProperty("iconNode", node);
});
