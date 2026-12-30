// Host-authorized notification operations.
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";
import { SendAdmin } from "./api.js";
import {
  ContactParams,
  SendConflict,
  SendNotFound,
  SendValidationError,
} from "./schema.js";
import * as S from "./operations.schema.js";
import { Schema } from "effect";
import { SendId } from "./schema.js";
import { TableQuery, tablePage } from "./table.schema.js";
const errors = [
  SendConflict,
  SendNotFound,
  SendValidationError,
  HttpApiError.InternalServerError,
];
export const SendOperationsGroup = HttpApiGroup.make("sendOperations")
  .annotate(OpenApi.Title, "Sending operations")
  .annotate(
    OpenApi.Description,
    "Monitor deliveries, review provider feedback and manage recipient suppressions.",
  )
  .add(
    HttpApiEndpoint.get("activityTable", "/tables/activity", {
      query: Schema.Struct({
        ...TableQuery.fields,
        contactId: Schema.optional(SendId),
        campaignId: Schema.optional(SendId),
      }),
      success: tablePage(S.DeliveryActivity, "NotificationActivityTablePage"),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse delivery activity")
      .annotate(
        OpenApi.Description,
        "Return delivery activity rows for the selected table filters.",
      ),
  )
  .add(
    HttpApiEndpoint.get("feedbackTable", "/tables/feedback", {
      query: Schema.Struct({
        ...TableQuery.fields,
        deliveryId: Schema.optional(SendId),
      }),
      success: tablePage(S.FeedbackRecord, "NotificationFeedbackTablePage"),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse provider feedback")
      .annotate(
        OpenApi.Description,
        "Return feedback records for the requested table page and filters.",
      ),
  )
  .add(
    HttpApiEndpoint.get("suppressionsTable", "/tables/suppressions", {
      query: TableQuery,
      success: tablePage(
        S.SuppressionRecord,
        "NotificationSuppressionTablePage",
      ),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse suppressions")
      .annotate(
        OpenApi.Description,
        "Populate the suppression table with matching recipient records.",
      ),
  )
  .add(
    HttpApiEndpoint.get("auditTable", "/tables/suppression-history", {
      query: TableQuery,
      success: tablePage(S.SuppressionAudit, "NotificationAuditTablePage"),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse suppression history")
      .annotate(
        OpenApi.Description,
        "Return a table page of changes to recipient suppressions.",
      ),
  )
  .add(
    HttpApiEndpoint.get("recipientsTable", "/tables/recipients", {
      query: Schema.Struct({ ...TableQuery.fields, campaignId: SendId }),
      success: tablePage(S.CampaignRecipient, "NotificationRecipientTablePage"),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse campaign recipients")
      .annotate(
        OpenApi.Description,
        "Return recipient rows for the selected campaign and table query.",
      ),
  )
  .add(
    HttpApiEndpoint.get("overview", "/operations/overview", {
      query: S.OperationWindow,
      success: S.SendingOverview,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Summarize sending activity")
      .annotate(
        OpenApi.Description,
        "Return sending metrics for the requested time window.",
      ),
  )
  .add(
    HttpApiEndpoint.get("activity", "/operations/deliveries", {
      query: S.ActivityQuery,
      success: S.ActivityPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List deliveries")
      .annotate(
        OpenApi.Description,
        "Return a page of deliveries matching the activity query.",
      ),
  )
  .add(
    HttpApiEndpoint.get("inspect", "/operations/deliveries/:id", {
      params: ContactParams,
      success: S.DeliveryInspection,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Inspect a delivery")
      .annotate(
        OpenApi.Description,
        "Retrieve delivery details by ID for troubleshooting.",
      ),
  )
  .add(
    HttpApiEndpoint.get("feedback", "/operations/feedback", {
      query: S.FeedbackQuery,
      success: S.FeedbackPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List feedback events")
      .annotate(
        OpenApi.Description,
        "Find provider feedback records matching the supplied filters.",
      ),
  )
  .add(
    HttpApiEndpoint.get("suppressions", "/operations/suppressions", {
      query: S.SuppressionQuery,
      success: S.SuppressionPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List suppressions")
      .annotate(
        OpenApi.Description,
        "Find recipients whose notifications are suppressed.",
      ),
  )
  .add(
    HttpApiEndpoint.get("audit", "/operations/suppression-history", {
      query: S.OperationQuery,
      success: S.SuppressionAuditPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List suppression changes")
      .annotate(
        OpenApi.Description,
        "Retrieve a page of suppression audit records.",
      ),
  )
  .add(
    HttpApiEndpoint.get("recipients", "/operations/recipients", {
      query: S.RecipientQuery,
      success: S.RecipientPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List campaign recipients")
      .annotate(
        OpenApi.Description,
        "Retrieve a page of recipients for the requested campaign.",
      ),
  )
  .add(
    HttpApiEndpoint.post("addSuppression", "/operations/suppressions", {
      payload: S.AddSuppression,
      success: S.SuppressionChange,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Add a suppression")
      .annotate(
        OpenApi.Description,
        "Suppress notifications for the specified recipient and return the change.",
      ),
  )
  .add(
    HttpApiEndpoint.post(
      "removeSuppression",
      "/operations/suppressions/:id/remove",
      {
        params: ContactParams,
        payload: S.RemoveSuppression,
        success: S.SuppressionChange,
        error: errors,
      },
    )
      .annotate(OpenApi.Summary, "Remove a suppression")
      .annotate(
        OpenApi.Description,
        "Lift the suppression identified by the path parameter and return the change.",
      ),
  )
  .prefix("/send")
  .middleware(SendAdmin);
export const SendOperationsApi = HttpApi.make("SendOperationsApi")
  .annotate(OpenApi.Title, "Notification operations API")
  .annotate(
    OpenApi.Description,
    "Track sending outcomes and control recipient suppressions.",
  )
  .add(SendOperationsGroup)
  .prefix("/api");
