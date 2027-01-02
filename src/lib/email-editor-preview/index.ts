import { Effect, Layer } from "effect";
import { Query, UiHttpApi } from "effect/ui";
import { KrakStackSiteApi } from "@/api";
import { KrakStackSiteApiClient } from "@/api-client";
import type { EmailRenderInput } from "@/lib/email-document/schema";

// Rendering is a read. Keep drafts out of shared and persisted caches.
export class EmailPreview extends UiHttpApi.QueryService<EmailPreview>()(
  "Registry/EmailPreview",
  {
    api: KrakStackSiteApi,
    client: KrakStackSiteApiClient,
    group: "registry",
    endpoint: "emailPreview",
    staleTime: 0,
    idleTimeToLive: 0,
    persist: false,
  },
) {}

const previewLayer = EmailPreview.layer.pipe(
  Layer.provide(KrakStackSiteApiClient.layer()),
  Layer.merge(Query.layer()),
);

export const previewEmailDocument = (payload: EmailRenderInput) =>
  EmailPreview.get({ payload }).pipe(Effect.provide(previewLayer));
