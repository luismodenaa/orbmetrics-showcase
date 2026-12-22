import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ShippingCostCauseHint,
  ShippingCostChangeDirection,
  ShippingCostObservationSource,
} from "@prisma/client";
import { ShippingCostDetector } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-detector";

const now = new Date("2026-08-21T12:00:00.000Z");

function context(overrides: Record<string, any> = {}) {
  const observation = {
    id: "observation-3",
    monitorKey: "account:item:variation",
    sellerCostCents: 1000,
    source: ShippingCostObservationSource.WEBHOOK,
    saleAt: now,
    shipmentExternalId: "shipment-3",
    sellerDiscountSignature: "discount-a",
    ...(overrides.observation ?? {}),
  };
  const state = overrides.state === undefined ? {
    baselineCents: 1000,
    baselineSampleSize: 3,
    candidateCents: null,
    candidateCount: 0,
    candidateStartedAt: null,
    activeChangeFingerprint: null,
    lastObservationId: "observation-2",
    lastObservationAt: new Date("2026-08-20T12:00:00.000Z"),
  } : overrides.state;
  return {
    observation,
    state,
    recentEligibleCosts: overrides.recentEligibleCosts ?? [
      { observationId: "observation-2", shipmentExternalId: "shipment-2", sellerCostCents: 1000, sellerDiscountSignature: "discount-a", saleAt: new Date("2026-08-20T12:00:00.000Z") },
      { observationId: "observation-1", shipmentExternalId: "shipment-1", sellerCostCents: 1000, sellerDiscountSignature: "discount-a", saleAt: new Date("2026-08-19T12:00:00.000Z") },
    ],
    previousPackage: overrides.previousPackage ?? null,
    currentPackage: overrides.currentPackage ?? null,
  } as never;
}

describe("ShippingCostDetector", () => {
  const detector = new ShippingCostDetector();

  it("ignora custo ausente e observação anterior ao checkpoint", () => {
    assert.deepEqual(detector.evaluate(context({ observation: { sellerCostCents: null } })), {
      state: null, outcome: "stale",
    });
    assert.deepEqual(detector.evaluate(context({
      observation: { saleAt: new Date("2026-08-01T00:00:00.000Z") },
    })), { state: null, outcome: "stale" });
  });

  it("seed aprende baseline estável sem abrir evento", () => {
    const learning = detector.evaluate(context({
      state: null,
      observation: { source: ShippingCostObservationSource.SEED },
      recentEligibleCosts: [],
    }));
    assert.equal(learning.outcome, "baseline_learning");
    assert.equal(learning.state!.baselineCents, null);

    const established = detector.evaluate(context({
      state: null,
      observation: { source: ShippingCostObservationSource.SEED },
    }));
    assert.equal(established.outcome, "baseline_established");
    assert.equal(established.state!.baselineCents, 1000);
    assert.equal(established.createEvent, undefined);
  });

  it("seed não altera baseline ou mudança ativa existente", () => {
    assert.equal(detector.evaluate(context({
      observation: { source: ShippingCostObservationSource.SEED },
      state: { baselineCents: 1000, activeChangeFingerprint: null },
    })).outcome, "stale");
    assert.equal(detector.evaluate(context({
      observation: { source: ShippingCostObservationSource.SEED },
      state: { baselineCents: null, activeChangeFingerprint: "active" },
    })).outcome, "stale");
  });

  it("preserva checkpoint novo durante aprendizado fora de ordem", () => {
    const result = detector.evaluate(context({
      observation: { saleAt: new Date("2026-08-01T00:00:00.000Z") },
      state: {
        baselineCents: null, baselineSampleSize: 1, activeChangeFingerprint: null,
        lastObservationId: "newer", lastObservationAt: new Date("2026-08-20T00:00:00.000Z"),
      },
      recentEligibleCosts: [],
    }));
    assert.equal(result.state!.lastObservationId, "newer");
    assert.equal(result.state!.lastObservationAt.toISOString(), "2026-08-20T00:00:00.000Z");
  });

  it("mantém baseline dentro da tolerância e descarta suspeita ativa", () => {
    const stable = detector.evaluate(context({ observation: { sellerCostCents: 1001 } }));
    assert.equal(stable.outcome, "stable");
    const dismissed = detector.evaluate(context({
      observation: { sellerCostCents: 999 },
      state: {
        baselineCents: 1000, baselineSampleSize: 10, candidateCents: 1200, candidateCount: 1,
        candidateStartedAt: now, activeChangeFingerprint: "fingerprint", lastObservationId: "old", lastObservationAt: new Date(0),
      },
    }));
    assert.equal(dismissed.outcome, "dismissed");
    assert.equal(dismissed.dismissFingerprint, "fingerprint");
    assert.equal(dismissed.state!.baselineSampleSize, 10);
  });

  it("acumula candidato somente em shipment distinto", () => {
    const state = {
      baselineCents: 1000, baselineSampleSize: 3, candidateCents: 1200, candidateCount: 0,
      candidateStartedAt: null, activeChangeFingerprint: "fingerprint", lastObservationId: "old", lastObservationAt: new Date(0),
    };
    const suspected = detector.evaluate(context({ state, observation: { sellerCostCents: 1201 } }));
    assert.equal(suspected.outcome, "suspected");
    assert.equal(suspected.state!.candidateCount, 1);
    assert.equal(suspected.state!.candidateStartedAt, now);

    const repeatedShipment = detector.evaluate(context({
      state, observation: { sellerCostCents: 1200, shipmentExternalId: "shipment-2" },
    }));
    assert.equal(repeatedShipment.createEvent !== undefined, true);
  });

  it("confirma candidato no terceiro shipment", () => {
    const result = detector.evaluate(context({
      observation: { sellerCostCents: 1200 },
      state: {
        baselineCents: 1000, baselineSampleSize: 3, candidateCents: 1200, candidateCount: 1,
        candidateStartedAt: now, activeChangeFingerprint: "fingerprint", lastObservationId: "old", lastObservationAt: new Date(0),
      },
    }));
    assert.equal(result.outcome, "confirmed");
    assert.equal(result.confirmFingerprint, "fingerprint");
    assert.equal(result.evidenceRole, "CONFIRMATION");
    assert.equal(result.state!.baselineCents, 1200);
  });

  it("abre aumento e identifica mudança de peso", () => {
    const result = detector.evaluate(context({
      observation: { sellerCostCents: 1200 },
      previousPackage: { heightMm: 1, widthMm: 2, lengthMm: 3, weightGrams: 100 },
      currentPackage: { heightMm: 1, widthMm: 2, lengthMm: 3, weightGrams: 120 },
    }));
    assert.equal(result.createEvent!.direction, ShippingCostChangeDirection.INCREASE);
    assert.equal(result.createEvent!.causeHint, ShippingCostCauseHint.WEIGHT);
    assert.equal(result.createEvent!.fingerprint.length, 64);
  });

  it("identifica dimensões, desconto e causa desconhecida em queda", () => {
    const dimensions = detector.evaluate(context({
      observation: { sellerCostCents: 800 },
      previousPackage: { heightMm: 1, widthMm: 2, lengthMm: 3, weightGrams: 100 },
      currentPackage: { heightMm: 1, widthMm: 5, lengthMm: 3, weightGrams: 100 },
    }));
    assert.equal(dimensions.createEvent!.direction, ShippingCostChangeDirection.DECREASE);
    assert.equal(dimensions.createEvent!.causeHint, ShippingCostCauseHint.PACKAGE_DIMENSIONS);

    const discount = detector.evaluate(context({
      observation: { sellerCostCents: 1200, sellerDiscountSignature: "new" },
    }));
    assert.equal(discount.createEvent!.causeHint, ShippingCostCauseHint.DISCOUNT);
    const unknown = detector.evaluate(context({
      observation: { sellerCostCents: 1200, sellerDiscountSignature: null },
    }));
    assert.equal(unknown.createEvent!.causeHint, ShippingCostCauseHint.UNKNOWN);
  });

  it("não estabelece moda em empate ou dominância insuficiente", () => {
    const subject = detector as any;
    assert.equal(subject.findStableMode([1000, 1000, 1200, 1200]), null);
    assert.equal(subject.findStableMode([1000, 1000, 1200, 1300]), null);
    assert.equal(subject.findStableMode([1000, 1000, 1000, 1200]), 1000);
  });
});
