import {
  Fragment,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Braces,
  Download,
  RefreshCw,
  Rows3,
  ScanText,
  Table,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useKrakstackLocale } from "@/components/ui/krakstack-provider";
import { cn } from "@/lib/utils";
import {
  downloadBlob,
  exportDisabled,
  exportFile,
  exportFormatActions,
  exportLabels,
  exportRequest,
  isExportFormat,
} from "../index";
import type {
  ExportAction,
  ExportButtonProps as ExportButtonOptions,
  ExportMenuProps,
  ExportRequest,
} from "../schema";

export type { ExportAction } from "../schema";
export type ExportButtonProps = (
  | (ExportButtonOptions & { onRequest?: never })
  | (Omit<ExportButtonOptions, "data"> & {
      data?: never;
      onRequest: (request: ExportRequest) => void | Promise<void>;
    })
) & {
  trigger?: ReactElement;
};

const icons = {
  csv: Rows3,
  json: Braces,
  pdf: ScanText,
  xlsx: Table,
};

export const ExportMenu = ({
  onExport,
  classes,
  trigger,
  ...props
}: Omit<ExportMenuProps, "actions"> & {
  actions: readonly (ExportAction & { icon?: ReactNode })[];
  trigger?: ReactElement;
  classes?: Partial<
    Record<
      "trigger" | "content" | "label" | "item" | "separator",
      string | undefined
    >
  >;
  onExport: (id: string) => void;
}) => {
  const locale = useKrakstackLocale(props.locale);
  const { label, loading } = exportLabels({ ...props, locale });
  const { pending, iconOnly, hideLabelOnMobile, actions } = props;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        data-table-slot="menu-trigger"
        aria-label={trigger ? undefined : label}
        aria-busy={!!pending}
        title={!trigger && iconOnly ? label : undefined}
        className={trigger ? classes?.trigger : undefined}
        disabled={exportDisabled(props)}
        render={
          trigger ?? (
            <Button
              variant="outline"
              size={iconOnly ? "icon" : "default"}
              className={cn(
                hideLabelOnMobile && "max-sm:size-9 max-sm:px-0",
                classes?.trigger,
              )}
            />
          )
        }
      >
        {!trigger && (
          <>
            {pending ? (
              <RefreshCw
                aria-hidden="true"
                className="motion-safe:animate-spin"
              />
            ) : (
              <Download aria-hidden="true" />
            )}
            {!iconOnly && (
              <span
                className={hideLabelOnMobile ? "hidden sm:inline" : undefined}
              >
                {pending ? loading : label}
              </span>
            )}
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-table-slot="menu"
        align="end"
        className={classes?.content}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel
            data-table-slot="menu-label"
            className={classes?.label}
          >
            {label}
          </DropdownMenuLabel>
          <DropdownMenuSeparator
            data-table-slot="menu-separator"
            className={classes?.separator}
          />
          {actions.map((action) => {
            const Icon = action.format && icons[action.format];
            return (
              <Fragment key={action.id}>
                {action.separatorBefore && (
                  <DropdownMenuSeparator
                    data-table-slot="menu-separator"
                    className={classes?.separator}
                  />
                )}
                <DropdownMenuItem
                  data-table-slot="menu-item"
                  className={classes?.item}
                  disabled={pending || action.disabled}
                  onClick={() => onExport(action.id)}
                >
                  {action.icon ?? (Icon && <Icon aria-hidden="true" />)}
                  {action.label}
                </DropdownMenuItem>
              </Fragment>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const ExportButton = ({
  data,
  formats,
  fileName,
  onRequest,
  pending,
  ...props
}: ExportButtonProps) => {
  const [failed, setFailed] = useState(false);
  const [requestPending, setRequestPending] = useState(false);
  const requestInFlight = useRef(false);
  const locale = useKrakstackLocale(props.locale);
  return (
    <>
      <ExportMenu
        {...props}
        pending={pending || requestPending}
        actions={exportFormatActions({ ...(formats && { formats }) })}
        onExport={async (format) => {
          if (pending || requestInFlight.current || !isExportFormat(format))
            return;
          setFailed(false);
          try {
            if (onRequest) {
              requestInFlight.current = true;
              setRequestPending(true);
              await onRequest(exportRequest(format, fileName));
            } else {
              const { content, type, filename } = exportFile(
                data,
                format,
                fileName,
              );
              downloadBlob(content, type, filename);
            }
          } catch {
            setFailed(true);
          } finally {
            if (onRequest) {
              requestInFlight.current = false;
              setRequestPending(false);
            }
          }
        }}
      />
      {failed && (
        <p className="text-destructive text-sm" role="alert">
          {exportLabels({ locale }).failed}
        </p>
      )}
    </>
  );
};
