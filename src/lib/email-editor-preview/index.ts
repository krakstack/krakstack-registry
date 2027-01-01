import { Effect } from "effect";
import { KrakStackSiteApiClient } from "@/api-client";
import type { EmailRenderInput } from "@/lib/email-document/schema";

export const previewEmailDocument = (payload: EmailRenderInput) =>
  KrakStackSiteApiClient.use(({ registry }) =>
    registry.emailPreview({ payload }),
  ).pipe(Effect.provide(KrakStackSiteApiClient.layer()));
