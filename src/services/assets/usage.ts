import { Assets } from "@krak-stack/registry/assets";
import { XbergProcessing } from "@krak-stack/registry/assets/processing/xberg";
import { ClamAVAssetScanner } from "@krak-stack/registry/assets/scanning/clamav";
import { assetWorkflowsLayer } from "@krak-stack/registry/assets/workflows";
import { ClamAV } from "@krak-stack/registry/clamav";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

const assetsLayer = Assets.layerWith({
  scanners: [ClamAVAssetScanner.pipe(Layer.provide(ClamAV.layer))],
  processor: XbergProcessing.layer,
});

export const assetRoutes = Assets.apiLayer().pipe(
  HttpRouter.provideRequest(
    assetWorkflowsLayer.pipe(Layer.provideMerge(assetsLayer)),
  ),
);
