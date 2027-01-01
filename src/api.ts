import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiMiddleware,
  OpenApi,
} from "effect/http-api";

import { HealthApiGroup } from "@krak-stack/registry/service-health";
import { DocsApiGroup } from "@/services/docs/api.group";
import {
  EmailRenderInput,
  EmailRenderResult,
} from "@/lib/email-document/schema";

export class EmailPreviewValidation extends HttpApiMiddleware.Service<EmailPreviewValidation>()(
  "site/EmailPreviewValidation",
  { error: HttpApiError.BadRequestNoContent },
) {}

const registry = HttpApiGroup.make("registry")
  .annotate(OpenApi.Title, "Registry")
  .annotate(OpenApi.Description, "Preview content from registry components.")
  .add(
    HttpApiEndpoint.post("emailPreview", "/registry/email-preview", {
      payload: EmailRenderInput,
      success: EmailRenderResult,
      error: [
        HttpApiError.BadRequestNoContent,
        HttpApiError.InternalServerErrorNoContent,
      ],
    })
      .annotateMerge(
        OpenApi.annotations({
          summary: "Preview an email",
          description:
            "Render an email document with sample variable values and return its subject, HTML, and plain text without sending it.",
        }),
      )
      .middleware(EmailPreviewValidation),
  );

export const KrakStackSiteApi = HttpApi.make("KrakStackSiteApi")
  .annotateMerge(
    OpenApi.annotations({
      title: "KrakStack Site API",
      version: "1.0.0",
      description: "API for the KrakStack website",
    }),
  )
  .add(HealthApiGroup)
  .add(DocsApiGroup)
  .add(registry)
  .prefix("/api");
