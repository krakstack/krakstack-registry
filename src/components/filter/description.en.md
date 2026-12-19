`Filter` adds filtering to a list, gallery, or table. Supply labeled fields with kind `text`, `number`, `date`, `boolean`, or `values`. For `values`, supply the selectable IDs and labels in `options`.

The caller owns the applied filters and decides how they affect the results. A `null` filter clears that field. **Clear all** removes every applied filter. `FilterSchema` describes the optional search term and typed filters that `ListQuery` accepts.

Render the button on its own or set `inMenubar` inside an existing menubar. Use `locale` or `KrakstackProvider` to choose English or French, and `labels` to override individual labels.

An active filter is marked with a dot on the menu trigger. Use `hideLabelOnMobile` to show the button label only on larger screens.

In React, pass a named button element as `trigger`, for example `trigger={<Button>Refine results</Button>}`. In Effect UI HTML, set `customTrigger: true` in `props` and pass `slots: { trigger: h.span("Refine results") }` to replace the button’s contents. Use `labels.filters` for its accessible name and `triggerClassName` to style the button.

## Variants

- `"button"` (default) opens the filter menu from a labeled button.
- `"icon"` opens the same menu from an icon-only button.
- `"bar"` shows applied filters inline. Select a chip to edit it, use **×** to remove it, or use **+** to add another field.

Render the bar on its own or alongside a button or icon instance. Pass both instances the same `fields` and `filters`, and route changes to the same state update: `onChange` in React or the `Changed` event in Effect UI HTML.
