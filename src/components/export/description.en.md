`ExportButton` takes JSON data and downloads it as CSV, JSON, PDF, or XLSX. Set `formats` to limit the choices and `fileName` to name the download.

CSV, PDF, and XLSX use object keys as columns, leave missing and null values blank, and write nested objects and arrays as JSON within their cells. Scalar values use a `value` column. CSV prefixes formula-like text with an apostrophe; XLSX stores it as plain text and preserves native number and boolean cells. PDF creates printable image-based pages, so text cannot be selected. JSON preserves the original structure and values.

Set `iconOnly` to always hide the visible label or `hideLabelOnMobile` to hide it on small screens. Both retain the accessible label.

In React, pass a named button element as `trigger`, for example `trigger={<Button>Download data</Button>}`. In Effect UI HTML, set `customTrigger: true` in `props` and pass `slots: { trigger: h.span("Download data") }` to replace the button’s contents. Use `label` for its accessible name and `triggerClassName` to style the button.

## Manual exports

Omit `data` to handle the export in your app, for example to download all results across paginated pages. The request contains `format` and `fileName` (default: `"export"`). To send it to an Effect HttpApi endpoint, use `ExportSchema` from `@krak-stack/registry/export/schema` as the endpoint’s `payload` schema. With a source install, import it from `@/components/export/schema`.

In React, supply `onRequest` instead of `data`. Return a promise to keep the menu busy until the download request completes. If it rejects, the button shows an error and can be used again.

```tsx
<ExportButton
  formats={["csv", "xlsx"]}
  fileName="report"
  onRequest={(request) => downloadReport(request)}
/>
```

In Effect UI HTML, omit `data` and handle `onEmit.Requested`. The button only emits the request; the parent must handle the download and supply its pending state to the button.

```ts
ExportButton(h, {
  props: {
    formats: ["csv", "xlsx"],
    fileName: "report",
    pending,
  },
  onEmit: {
    Requested: ({ format, fileName }) => Msg.ExportReport({ format, fileName }),
  },
});
```

For a server export, the app calls the endpoint and downloads the response. Pass any report filters separately and enforce access in the endpoint.
