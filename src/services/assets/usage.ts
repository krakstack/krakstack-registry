import { Assets } from "@krak-stack/registry/assets";
import { assetUploadScanWorkflowLayer } from "@krak-stack/registry/assets/workflows";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

const uploads = assetUploadScanWorkflowLayer.pipe(
  Layer.provideMerge(Assets.layer()),
);

export const assetRoutes = Assets.apiLayer().pipe(
  HttpRouter.provideRequest(uploads),
);
