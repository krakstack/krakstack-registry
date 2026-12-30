import { Context } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
  HttpApiMiddleware,
} from "effect/http-api";
import { ContactParams, SendNotFound, SendValidationError } from "./schema.js";
import * as S from "./delivery.schema.js";

export class CurrentDeliveryAdmin extends Context.Service<
  CurrentDeliveryAdmin,
  {
    readonly reference: string;
    readonly access: typeof S.DeliveryAdminAccess.Type;
  }
>()("@krak-stack/notifications/CurrentDeliveryAdmin") {}

// No default or SendAdmin fallback. Hosts must explicitly grant staff scope.
export class DeliveryAdmin extends HttpApiMiddleware.Service<
  DeliveryAdmin,
  { provides: CurrentDeliveryAdmin }
>()("@krak-stack/notifications/DeliveryAdmin", {
  error: [HttpApiError.Unauthorized, HttpApiError.Forbidden],
}) {}
const errors = [
  SendNotFound,
  SendValidationError,
  HttpApiError.InternalServerError,
];
export const DeliveryAdminGroup = HttpApiGroup.make("notificationDeliveries")
  .annotate(OpenApi.Title, "Delivery administration")
  .annotate(
    OpenApi.Description,
    "Inspect deliveries within the staff member's access scope.",
  )
  .add(
    HttpApiEndpoint.get("overview", "/overview", {
      query: S.DeliveryOverviewQuery,
      success: S.DeliveryOverview,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Summarize deliveries")
      .annotate(
        OpenApi.Description,
        "Return delivery metrics for the selected query.",
      ),
  )
  .add(
    HttpApiEndpoint.get("activityTable", "/activity", {
      query: S.DeliveryTableQuery,
      success: S.AdminDeliveryPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse delivery activity")
      .annotate(
        OpenApi.Description,
        "Return a page of delivery records for the staff activity table.",
      ),
  )
  .add(
    HttpApiEndpoint.get("inspect", "/:id", {
      params: ContactParams,
      query: S.DeliverySelection,
      success: S.AdminDeliveryInspection,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Inspect a delivery")
      .annotate(
        OpenApi.Description,
        "Look up a delivery by ID within the selected scope.",
      ),
  )
  .prefix("/send/staff/deliveries")
  .middleware(DeliveryAdmin);
export const DeliveryAdminApi = HttpApi.make("NotificationDeliveryAdminApi")
  .annotate(OpenApi.Title, "Delivery administration API")
  .annotate(
    OpenApi.Description,
    "Give authorized staff access to notification delivery reports.",
  )
  .add(DeliveryAdminGroup)
  .prefix("/api");
