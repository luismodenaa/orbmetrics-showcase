import * as assert from "node:assert/strict";
import { it } from "node:test";
import { safeOperationalId, safeOperationalQueue, safeOperationalVersion, safeOperationalState, safeOperationalPhase, safeOperationalEvent, safeOperationalService, safeOperationalTime, safeOperationalClassification } from "@orbmetrics/core/operational-mcp/helpers/safe-output";

it("IDs reject malformed, oversized, credential-prefixed and JWT-shaped text",()=>{
  for(const value of [undefined,123,"","a".repeat(129),"token:synthetic-value","Bearer:synthetic-value","cookie.synthetic","eyJsynthetic.signature"])
    assert.equal(safeOperationalId(value),null);
  assert.equal(safeOperationalId("job-123:attempt.1"),"job-123:attempt.1");
});
it("queue projection requires an operational namespace rather than arbitrary text",()=>{
  for(const value of [null,"queue-a","token.provider-secret-synthetic","marketplace.secret.value"])
    assert.equal(safeOperationalQueue(value),null);
  assert.equal(safeOperationalQueue("marketplace.onboarding.core"),"marketplace.onboarding.core");
});
it("version projection accepts release hashes/versions and rejects arbitrary technical-looking text",()=>{
  for(const value of [undefined,12,"Bearer:synthetic-provider-token","release-jane","1.2.3-secret"])
    assert.equal(safeOperationalVersion(value),null);
  assert.equal(safeOperationalVersion("a".repeat(40)),"a".repeat(40));
  assert.equal(safeOperationalVersion("v1.2.3-rc.1"),"v1.2.3-rc.1");
});
it("states, phases and event types use field-specific vocabularies",()=>{
  assert.equal(safeOperationalState(1),null);assert.equal(safeOperationalState("unrecognized"),null);assert.equal(safeOperationalState("healthy"),"healthy");
  for(const value of [null,"unrelated.value","secret:synthetic","items_private_name"])assert.equal(safeOperationalPhase(value),null);
  assert.equal(safeOperationalPhase("items_multiget"),"items_multiget");
  for(const value of [null,"unrelated-value","token:synthetic"])assert.equal(safeOperationalEvent(value),null);
  assert.equal(safeOperationalEvent("job_completed"),"job_completed");
  assert.equal(safeOperationalClassification(undefined),null);assert.equal(safeOperationalClassification("secret:value"),null);
  assert.equal(safeOperationalClassification("auth_terminal"),"auth_terminal");
});
it("service names and timestamps never echo unknown values",()=>{
  assert.equal(safeOperationalService(4),null);assert.equal(safeOperationalService("secret-name"),null);
  assert.equal(safeOperationalService("orbmetrics-workers"),"orbmetrics-workers");
  assert.equal(safeOperationalTime("synthetic-private-data"),null);assert.equal(safeOperationalTime(new Date(NaN)),null);
  assert.equal(safeOperationalTime(new Date("2026-11-06T00:00:00.000Z")),"2026-11-06T00:00:00.000Z");
});
