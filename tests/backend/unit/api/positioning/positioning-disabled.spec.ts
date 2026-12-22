import * as assert from "node:assert/strict";
import "reflect-metadata";
import { it } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { AdsModule } from "../../../../../apps/api/src/ads/ads.module";
import { AppModule } from "../../../../../apps/api/src/app.module";
import { PositioningModule } from "../../../../../apps/api/src/positioning/positioning.module";
import { PositioningController } from "../../../../../apps/api/src/positioning/positioning.controller";

it("does not compose positioning routes in the API and preserves their implementation and Ads", () => {
  const imports =
    (Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) as
      | unknown[]
      | undefined) ?? [];
  const positioningControllers = Reflect.getMetadata(
    MODULE_METADATA.CONTROLLERS,
    PositioningModule,
  ) as unknown[] | undefined;

  assert.equal(imports.includes(PositioningModule), false);
  assert.equal(imports.includes(AdsModule), true);
  assert.deepEqual(positioningControllers, [PositioningController]);
});
