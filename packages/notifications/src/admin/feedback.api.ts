// Provider-authenticated notification feedback ingestion.
import { Context } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
  HttpApiMiddleware,
} from "effect/http-api";
import {
  FeedbackPayload,
  FeedbackProvider,
  FeedbackReceipt,
  SendConflict,
  SendValidationError,
} from "./schema.js";

export class CurrentFeedbackSource extends Context.Service<
  CurrentFeedbackSource,
  { readonly provider: typeof FeedbackProvider.Type }
>()("@krak-stack/send/CurrentFeedbackSource") {}

// The host must authenticate the provider or its trusted ingestion worker and
// bind it to this installation. This is NOT an unsigned SNS/webhook endpoint.
export class SendFeedbackAccess extends HttpApiMiddleware.Service<
  SendFeedbackAccess,
  { provides: CurrentFeedbackSource }
>()("@krak-stack/send/SendFeedbackAccess", {
  error: [HttpApiError.Unauthorized, HttpApiError.Forbidden],
}) {}

export const SendFeedbackGroup = HttpApiGroup.make("sendFeedback")
  .annotate(OpenApi.Title, "Provider feedback")
  .annotate(
    OpenApi.Description,
    "Accept delivery feedback from authenticated providers or trusted workers.",
  )
  .add(
    HttpApiEndpoint.post("record", "/send/feedback", {
      payload: FeedbackPayload,
      success: FeedbackReceipt,
      error: [
        SendConflict,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Record delivery feedback")
      .annotate(
        OpenApi.Description,
        "Store a feedback event for the authenticated provider and return its receipt.",
      ),
  )
  .middleware(SendFeedbackAccess);
export const SendFeedbackApi = HttpApi.make("SendFeedbackApi")
  .annotate(OpenApi.Title, "Notification feedback API")
  .annotate(
    OpenApi.Description,
    "Ingest provider events for notification deliveries.",
  )
  .add(SendFeedbackGroup)
  .prefix("/api");
