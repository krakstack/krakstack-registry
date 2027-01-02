import { Redacted, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AssetInput } from "../../asset-input/html";
import type { AssetLibraryAccess } from "../../../library";
import { hasAssetPermission } from "../../../../schema";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { CopyButton, WriteClipboard } from "@/components/copy-button/html";
import { Button, buttonVariants } from "@/components/effectcn/button";
import {
  DialogBackdrop,
  DialogCloseIcon,
  DialogDescription,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogViewport,
} from "@/components/effectcn/dialog";
import { inputVariants } from "@/components/effectcn/input";
import { DataTable, type DataTableColumn } from "@/components/data-table/html";
import { DataTableStatusSchema } from "@/components/data-table/schema";
import { fileTypeIconRenderer } from "@/components/file-input/html";
import { krakstackLocaleRead } from "@/components/krakstack-provider/html";
import {
  Download,
  FileText,
  FolderOpen,
  Link2,
  Package,
  Pencil,
  RefreshCw,
  Trash2,
} from "@/lib/lucide-effect";
import { AssetActionSchema, AssetTablePropsSchema } from "../schema";
import { assetTableClasses } from "../classes";
import {
  AssetTableMessage as Message,
  AssetTableEvents,
  AssetTableManagementMessage as Manage,
  assetTableManagementOptions,
  assetTableManagementBehaviours,
  pendingAssetRows,
  assetTableLibraryOptions,
  assetTableManagementLayer,
  assetCopyUrl,
  assetNameReference,
  assetTypeLabel,
  packageEntries,
  packageLayer,
  staticPackageLayer,
  assetTableBuiltinActions,
  assetTableBehaviours,
  assetTableMessages,
  assetTableOptions,
  assetUrl,
} from "../index";

export { AssetTableEvents } from "../index";

const actionIcons = {
  download: Download,
  copyLink: Link2,
  edit: Pencil,
  replace: RefreshCw,
  delete: Trash2,
};

const props = AssetTablePropsSchema.mapFields((fields) => ({
  ...fields,
  actions: Schema.optionalKey(Schema.Array(AssetActionSchema)),
  bulkDelete: Schema.optionalKey(Schema.Boolean),
  status: Schema.optionalKey(DataTableStatusSchema),
})).annotate({ identifier: "AssetTableHtmlProps" });
export type AssetTableProps = typeof props.Type;
export type { AssetTableItem } from "../schema";

const ConnectedAssetTable = Html.component({
  ...assetTableManagementOptions,
  name: "AssetTableLibrary",
  props,
  reads: { localeConfig: krakstackLocaleRead },
  queries: assetTableLibraryOptions.queries,
})
  .make({
    ...assetTableManagementBehaviours,
    view: (h, model) => {
      const result = h.queries.library;
      const { access, actions = [] } = h.props;
      const can = (permission: AssetLibraryAccess["permissions"][number]) =>
        hasAssetPermission(access?.permissions, permission);
      const locale = h.props.locale ?? h.reads.localeConfig?.locale ?? "en";
      const labels = assetTableMessages(locale, h.props.messages);
      const assets =
        can("list") && AsyncResult.isSuccess(result) ? result.value.items : [];
      const canRename = can("rename");
      const canReplace = can("replace");
      const replacement = canReplace
        ? assets.find(({ id }) => id === model.replaceId)
        : undefined;
      const canDelete = can("delete") && !model.deleting;
      const edit = canRename ? model.edit : null;
      const saving = edit?.status === "saving";
      const table = LibraryTableView(h, {
        props: {
          ...h.props,
          assets: pendingAssetRows(assets, edit),
          actions: [
            ...actions,
            ...(canRename ? (["edit"] as const) : []),
            ...(canReplace ? (["replace"] as const) : []),
            ...(canDelete ? ["delete" as const] : []),
          ],
          bulkDelete: h.props.bulkDelete ?? can("delete"),
          status: {
            ...(can("list") && AsyncResult.isInitial(result)
              ? { loading: true }
              : {}),
            ...(can("list") && AsyncResult.isFailure(result)
              ? { error: labels.loadFailed }
              : {}),
            ...h.props.status,
          },
        },
        onEmit: (event) => {
          if (event._tag === "DeleteSelected")
            return h.props.bulkDelete === undefined
              ? canDelete
                ? Manage.Delete({ ids: event.assetIds })
                : undefined
              : event;
          if (actions.includes(event.action)) return event;
          if (event.action === "edit" && canRename) {
            const asset = assets.find(({ id }) => id === event.assetId);
            return asset && Manage.Edit({ id: asset.id, name: asset.name });
          }
          if (event.action === "replace" && canReplace)
            return Manage.Replace({ id: event.assetId });
          if (event.action === "delete" && canDelete)
            return Manage.Delete({ ids: [event.assetId] });
          return event;
        },
      });
      return h.div.class("grid gap-4").children(
        replacement &&
          h.div.children(
            AssetInput(h, {
              key: replacement.id,
              props: {
                label: `${labels.replace}: ${replacement.name}`,
                access,
                locale,
                replaceId: replacement.id,
              },
              onEmit: (event) =>
                event._tag === "Published"
                  ? Manage.Replace({ id: null })
                  : undefined,
            }),
            h.button
              .attr("type", "button")
              .on("click", Manage.Replace({ id: null }))
              .children(labels.close),
          ),
        model.failed &&
          h.p
            .attr("role", "alert")
            .class("text-destructive text-sm")
            .children(labels.deleteFailed),
        edit &&
          Dialog(h, {
            props: { open: !saving },
            onEmit: (event) =>
              event._tag === "RequestedClose" ? Manage.CloseEdit() : undefined,
            view: (dialog) =>
              h.div.children(
                dialog.portal(h.div.class("relative z-50"))?.children(
                  DialogBackdrop(h, dialog),
                  DialogViewport(h, dialog).children(
                    DialogPopup(h, dialog).children(
                      DialogHeader(h).children(
                        DialogTitle(h, dialog).children(labels.edit),
                        DialogDescription(h, dialog).children(
                          labels.renameDescription,
                        ),
                      ),
                      h.form
                        .class("grid gap-4")
                        .attr("aria-busy", saving ? "true" : "false")
                        .on("submit", () => Manage.SaveName())
                        .children(
                          h.input
                            .class(inputVariants())
                            .attrs({
                              "aria-label": labels.name,
                              "aria-invalid":
                                edit.status === "invalid" ? "true" : undefined,
                              disabled: saving ? "" : undefined,
                            })
                            .value(edit.name)
                            .on("input", ({ value }) =>
                              Manage.ChangeName({ name: value }),
                            ),
                          (edit.status === "invalid" ||
                            edit.status === "failed") &&
                            h.p
                              .attr("role", "alert")
                              .class("text-destructive text-sm")
                              .children(
                                edit.status === "invalid"
                                  ? labels.renameInvalid
                                  : labels.renameFailed,
                              ),
                          h.div.class("flex justify-end gap-2").children(
                            !h.props.dialogCloseIcon &&
                              h.button
                                .class(buttonVariants({ variant: "outline" }))
                                .attrs({
                                  type: "button",
                                  disabled: saving ? "" : undefined,
                                })
                                .on("click", Manage.CloseEdit())
                                .children(labels.close),
                            h.button
                              .class(buttonVariants())
                              .attrs({
                                type: "submit",
                                disabled: saving ? "" : undefined,
                              })
                              .children(labels.save),
                          ),
                        ),
                      h.props.dialogCloseIcon &&
                        !saving &&
                        DialogCloseIcon(h, dialog, { label: labels.close }),
                    ),
                  ),
                ),
              ),
          }),
        can("create")
          ? AssetInput(h, {
              props: {
                label: labels.title,
                access,
                locale,
                multiple: true,
                disabled: Boolean(replacement),
                dropZone: true,
                uploadTrigger: "button",
                showUploadTrigger: h.props.showUploadTrigger,
                dialogCloseIcon: h.props.dialogCloseIcon,
              },
              slots: { dropContent: table },
            })
          : table,
      );
    },
  })
  .pipe(Component.provide(assetTableManagementLayer));

export const AssetTable = Html.component({
  name: "AssetTableConnection",
  props,
  model: Schema.Null,
  message: AssetTableEvents,
  events: AssetTableEvents,
  restore: false,
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    h.props.assets === undefined && h.props.access
      ? ConnectedAssetTable(h, {
          key: h.props.access.scopeKey,
          props: h.props,
          onEmit: (event) => event,
        })
      : StaticTableView(h, { props: h.props, onEmit: (event) => event }),
});

const AssetTableView = Html.component({
  ...assetTableOptions,
  props,
  reads: { localeConfig: krakstackLocaleRead },
})
  .make({
    ...assetTableBehaviours,
    view: (h, model) => {
      const {
        assets = [],
        messages,
        status,
        actions = [],
        bulkDelete,
        timeZone,
      } = h.props;
      const locale = h.props.locale ?? h.reads.localeConfig?.locale ?? "en";
      const labels = assetTableMessages(locale, messages);
      const dateOptions = {
        timeZone,
        dateStyle: "medium",
        timeStyle: "short",
      } as const;
      const columns: DataTableColumn[] = [
        { id: "id", headerName: labels.id, type: "text" },
        {
          id: "name",
          headerName: labels.name,
          type: "reference",
          minWidth: 160,
          typeOptions: {
            imageVariant: "square",
            fallbackIcons: Object.fromEntries(
              assets.map(({ id, mimeType, isPackage }) => [
                id,
                isPackage ? Package : fileTypeIconRenderer(mimeType),
              ]),
            ),
          },
        },
        {
          id: "mimeType",
          headerName: labels.type,
          type: "text",
          display: "badge",
          typeOptions: {
            options: [
              ...new Set(assets.map((asset) => assetTypeLabel(asset, labels))),
            ]
              .filter(Boolean)
              .map((value) => ({
                value,
                icon:
                  value === labels.zipPackage
                    ? Package
                    : fileTypeIconRenderer(value),
              })),
          },
        },
        {
          id: "byteSize",
          headerName: labels.size,
          type: "number",
          typeOptions: { format: "bytes" },
        },
        {
          id: "createdAt",
          headerName: labels.created,
          type: "dateTime",
          typeOptions: dateOptions,
        },
        {
          id: "updatedAt",
          headerName: labels.updated,
          type: "dateTime",
          typeOptions: dateOptions,
        },
      ];
      const dialogAsset = assets.find(({ id }) => id === model.copyLinkAssetId);
      const contents = h.queries.contents;
      const canRead = h.props.access?.permissions.includes("read");
      const selected =
        canRead &&
        assets.find((asset) => asset.id === model.packageId && asset.isPackage);
      const url = dialogAsset && assetUrl(dialogAsset);
      const dialogUrl = url && assetCopyUrl(url);
      return h.div.class("min-w-0").children(
        DataTable(h, {
          props: {
            label: labels.title,
            classes: assetTableClasses,
            locale,
            columnDefs: columns,
            rowData: assets.map((asset) => {
              const { id, name, byteSize, createdAt, updatedAt } = asset;
              return {
                id,
                label: name,
                actions: [
                  ...(asset.isPackage && canRead
                    ? [
                        {
                          id: "contents",
                          name: labels.contents,
                          icon: FolderOpen,
                        },
                      ]
                    : []),
                  ...[
                    ...new Set([
                      ...(assetUrl(asset) ? assetTableBuiltinActions : []),
                      ...actions,
                    ]),
                  ].map((action) => ({
                    id: action,
                    name: labels[action],
                    icon: actionIcons[action],
                    variant:
                      action === "delete"
                        ? ("destructive" as const)
                        : ("default" as const),
                  })),
                ],
                cells: {
                  id,
                  name: assetNameReference(asset),
                  mimeType: assetTypeLabel(asset, labels),
                  byteSize,
                  createdAt: createdAt.toISOString(),
                  updatedAt: updatedAt.toISOString(),
                },
              };
            }),
            initialState: { columnVisibility: { id: false } },
            status: {
              empty: labels.empty,
              ...(status?.empty === undefined && {
                emptyDescription: labels.emptyDescription,
              }),
              ...status,
            },
            search: true,
            features: {
              pagination: { mode: "client" },
              columnVisibility: true,
              export: { baseName: "assets" },
            },
            selection: bulkDelete
              ? {
                  bulkActions: [
                    {
                      id: "delete",
                      name: labels.deleteSelected,
                      variant: "destructive",
                    },
                  ],
                }
              : undefined,
          },
          onEmit: (event) => {
            if (
              event._tag === "RowActionRequested" &&
              event.actionId === "contents"
            )
              return Message.Contents({ assetId: event.rowId });
            if (
              event._tag === "RowActionRequested" &&
              Schema.is(AssetActionSchema)(event.actionId)
            )
              return (
                actions.includes(event.actionId)
                  ? Message.ActionRequested
                  : Message.BuiltinRequested
              )({
                action: event.actionId,
                assetId: event.rowId,
              });
            if (
              event._tag === "BulkActionRequested" &&
              event.actionId === "delete"
            )
              return Message.DeleteSelected({ assetIds: event.rowIds });
          },
        }),
        h.p
          .attr("role", "status")
          .class("sr-only")
          .children(model.copied ? labels.linkCopied : ""),
        selected &&
          Dialog(h, {
            props: { open: true },
            onEmit: (event) =>
              event._tag === "RequestedClose" ? Message.Dismiss() : undefined,
            view: (dialog) =>
              h.div.children(
                dialog.portal(h.div.class("relative z-50"))?.children(
                  DialogBackdrop(h, dialog),
                  DialogViewport(h, dialog).children(
                    DialogPopup(h, dialog, {
                      class: "min-w-0 max-h-[85dvh] overflow-y-auto",
                    }).children(
                      DialogHeader(h).children(
                        DialogTitle(h, dialog)
                          .class("break-words pr-8")
                          .children(selected.name),
                        DialogDescription(h, dialog).children(
                          labels.zipPackage,
                        ),
                      ),
                      AsyncResult.isFailure(contents)
                        ? h.div.class("grid gap-2").children(
                            h.p
                              .attr("role", "alert")
                              .children(labels.contentsFailed),
                            Button(h, {
                              props: { type: "button" },
                              onPress: Message.Contents({
                                assetId: selected.id,
                              }),
                            }).children(labels.retry),
                          )
                        : AsyncResult.isInitial(contents)
                          ? h.p
                              .attr("role", "status")
                              .children(labels.contentsLoading)
                          : h.ul
                              .class("divide-y rounded-lg border text-sm")
                              .children(
                                packageEntries(contents.value).map((entry) =>
                                  h.li
                                    .key(entry.path)
                                    .attr("title", entry.path)
                                    .class("flex items-center gap-2 p-2")
                                    .style({
                                      paddingInlineStart: `${12 + Math.min(entry.depth, 8) * 20}px`,
                                    })
                                    .children(
                                      (entry.folder ? FolderOpen : FileText)(
                                        h,
                                        {
                                          size: 16,
                                        },
                                      ),
                                      h.span
                                        .class(
                                          entry.folder
                                            ? "font-medium break-all"
                                            : "break-all",
                                        )
                                        .children(entry.name),
                                    ),
                                ),
                              ),
                      DialogCloseIcon(h, dialog, { label: labels.close }),
                    ),
                  ),
                ),
              ),
          }),
        dialogAsset &&
          dialogUrl &&
          Dialog(h, {
            props: { open: true },
            onEmit: (event) =>
              event._tag === "RequestedClose" ? Message.Dismiss() : undefined,
            view: (dialog) =>
              h.div.children(
                dialog.portal(h.div.class("relative z-50"))?.children(
                  DialogBackdrop(h, dialog),
                  DialogViewport(h, dialog).children(
                    DialogPopup(h, dialog, {
                      class: "min-w-0 overflow-y-auto",
                    }).children(
                      DialogHeader(h).children(
                        DialogTitle(h, dialog)
                          .class("break-words")
                          .children(dialogAsset.name),
                        DialogDescription(h, dialog).children(
                          labels.copyLinkUnavailable,
                        ),
                      ),
                      h.div.class("flex min-w-0 items-center gap-2").children(
                        h.input
                          .class(inputVariants())
                          .attrs({
                            "aria-label": labels.copyLink,
                            readonly: "",
                          })
                          .value(dialogUrl),
                        CopyButton(h, {
                          props: {
                            value: Redacted.make(dialogUrl),
                            accessibleLabel: labels.copyLink,
                            locale,
                          },
                        }),
                      ),
                      h.props.dialogCloseIcon
                        ? DialogCloseIcon(h, dialog, { label: labels.close })
                        : dialog
                            .close(
                              h.button
                                .class(buttonVariants({ variant: "outline" }))
                                .attr("type", "button"),
                            )
                            .children(labels.close),
                    ),
                  ),
                ),
              ),
          }),
      );
    },
  })
  .pipe(Component.provide(WriteClipboard.browser));

const LibraryTableView = AssetTableView.pipe(Component.provide(packageLayer));
const StaticTableView = AssetTableView.pipe(
  Component.provide(staticPackageLayer),
);
