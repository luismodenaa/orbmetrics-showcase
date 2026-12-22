import "reflect-metadata";
import * as assert from "node:assert/strict";
import { test } from "node:test";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { FilterOrdersDto } from "@orbmetrics/api/orders/dto/filter-orders.dto";

test("converts valid missingCost query values to booleans", async () => {
  const enabled = plainToInstance(FilterOrdersDto, { missingCost: "true" });
  const disabled = plainToInstance(FilterOrdersDto, { missingCost: "false" });

  assert.equal(enabled.missingCost, true);
  assert.equal(disabled.missingCost, false);
  assert.deepEqual(await validate(enabled), []);
  assert.deepEqual(await validate(disabled), []);
});

test("rejects an invalid missingCost query value", async () => {
  const dto = plainToInstance(FilterOrdersDto, { missingCost: "yes" });
  const errors = await validate(dto);

  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.property, "missingCost");
});
