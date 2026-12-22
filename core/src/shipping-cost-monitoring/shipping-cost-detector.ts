import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  ShippingCostCauseHint,
  ShippingCostChangeDirection,
  ShippingCostObservationSource,
} from "@prisma/client";
import {
  SHIPPING_COST_MONITOR_RULE,
  type ShippingCostDetectorContext,
  type ShippingCostDetectorDecision,
  type ShippingCostMonitorStateUpdate,
  type ShippingPackageSnapshotView,
} from "./shipping-cost-monitoring.types";

@Injectable()
export class ShippingCostDetector {
  evaluate(context: ShippingCostDetectorContext): ShippingCostDetectorDecision {
    const { observation, state } = context;
    const currentCost = observation.sellerCostCents;
    if (currentCost === null) {
      return { state: null, outcome: "stale" };
    }

    if (
      observation.source !== ShippingCostObservationSource.SEED &&
      state?.lastObservationAt &&
      observation.saleAt.getTime() < state.lastObservationAt.getTime() &&
      state.baselineCents !== null
    ) {
      return { state: null, outcome: "stale" };
    }

    const costs = [
      ...context.recentEligibleCosts
        .slice(0, SHIPPING_COST_MONITOR_RULE.baselineWindowSize - 1)
        .map((entry) => entry.sellerCostCents)
        .reverse(),
      currentCost,
    ].slice(-SHIPPING_COST_MONITOR_RULE.baselineWindowSize);

    // O seed histórico serve apenas para formar a primeira linha de base.
    // Ele nunca abre, confirma ou encerra um alerta visível ao usuário.
    if (observation.source === ShippingCostObservationSource.SEED) {
      if (
        state?.activeChangeFingerprint ||
        (state !== null && state.baselineCents !== null)
      ) {
        return { state: null, outcome: "stale" };
      }
      const stableBaseline = this.findStableMode(costs);
      const baselineCents = stableBaseline ?? state?.baselineCents ?? null;
      const nextState = this.stateUpdate(context, {
        baselineCents,
        baselineSampleSize: costs.length,
        candidateCents: null,
        candidateCount: 0,
        candidateStartedAt: null,
        activeChangeFingerprint: null,
      });
      this.preserveNewerCheckpoint(nextState, state, observation.saleAt);

      return {
        state: nextState,
        outcome:
          baselineCents === null ? "baseline_learning" : "baseline_established",
      };
    }

    if (state === null || state.baselineCents === null) {
      const stableBaseline = this.findStableMode(costs);
      const nextState = this.stateUpdate(context, {
        baselineCents: stableBaseline,
        baselineSampleSize: costs.length,
        candidateCents: null,
        candidateCount: 0,
        candidateStartedAt: null,
        activeChangeFingerprint: null,
      });
      // Reconciles podem listar vendas da mais nova para a mais antiga. Antes
      // de existir baseline, essas amostras só ensinam a moda e não devem
      // recuar o checkpoint nem abrir evento retroativo.
      this.preserveNewerCheckpoint(nextState, state, observation.saleAt);

      return {
        state: nextState,
        outcome:
          stableBaseline === null
            ? "baseline_learning"
            : "baseline_established",
      };
    }

    const baselineCents = state.baselineCents;
    const withinBaseline =
      Math.abs(currentCost - baselineCents) <=
      SHIPPING_COST_MONITOR_RULE.toleranceCents;

    if (withinBaseline) {
      return {
        state: this.stateUpdate(context, {
          baselineCents,
          baselineSampleSize: Math.min(
            SHIPPING_COST_MONITOR_RULE.baselineWindowSize,
            Math.max(1, state.baselineSampleSize + 1),
          ),
          candidateCents: null,
          candidateCount: 0,
          candidateStartedAt: null,
          activeChangeFingerprint: null,
        }),
        dismissFingerprint: state.activeChangeFingerprint,
        outcome: state.activeChangeFingerprint ? "dismissed" : "stable",
      };
    }

    const matchesCandidate =
      state.candidateCents !== null &&
      Math.abs(currentCost - state.candidateCents) <=
        SHIPPING_COST_MONITOR_RULE.toleranceCents;
    const isDistinctShipment =
      state.lastObservationId !== observation.id &&
      context.recentEligibleCosts[0]?.shipmentExternalId !==
        observation.shipmentExternalId;

    if (matchesCandidate && isDistinctShipment) {
      const candidateCount = state.candidateCount + 1;
      if (candidateCount >= SHIPPING_COST_MONITOR_RULE.confirmationCount) {
        return {
          state: this.stateUpdate(context, {
            baselineCents: state.candidateCents,
            baselineSampleSize: candidateCount,
            candidateCents: null,
            candidateCount: 0,
            candidateStartedAt: null,
            activeChangeFingerprint: null,
          }),
          confirmFingerprint: state.activeChangeFingerprint ?? undefined,
          evidenceRole: "CONFIRMATION",
          outcome: "confirmed",
        };
      }

      return {
        state: this.stateUpdate(context, {
          baselineCents,
          baselineSampleSize: state.baselineSampleSize,
          candidateCents: state.candidateCents,
          candidateCount,
          candidateStartedAt: state.candidateStartedAt ?? observation.saleAt,
          activeChangeFingerprint: state.activeChangeFingerprint,
        }),
        outcome: "suspected",
      };
    }

    const fingerprint = this.fingerprint(
      observation.monitorKey,
      baselineCents,
      currentCost,
      observation.id,
    );
    const differenceCents = currentCost - baselineCents;

    return {
      state: this.stateUpdate(context, {
        baselineCents,
        baselineSampleSize: state.baselineSampleSize,
        candidateCents: currentCost,
        candidateCount: 1,
        candidateStartedAt: observation.saleAt,
        activeChangeFingerprint: fingerprint,
      }),
      dismissFingerprint: state.activeChangeFingerprint,
      createEvent: {
        fingerprint,
        direction:
          differenceCents > 0
            ? ShippingCostChangeDirection.INCREASE
            : ShippingCostChangeDirection.DECREASE,
        previousCostCents: baselineCents,
        currentCostCents: currentCost,
        differenceCents,
        causeHint: this.resolveCauseHint(context),
      },
      evidenceRole: "TRIGGER",
      outcome: "suspected",
    };
  }

  private stateUpdate(
    context: ShippingCostDetectorContext,
    values: Omit<
      ShippingCostMonitorStateUpdate,
      "lastObservationId" | "lastObservationAt" | "ruleVersion"
    >,
  ): ShippingCostMonitorStateUpdate {
    return {
      ...values,
      lastObservationId: context.observation.id,
      lastObservationAt: context.observation.saleAt,
      ruleVersion: SHIPPING_COST_MONITOR_RULE.version,
    };
  }

  private preserveNewerCheckpoint(
    nextState: ShippingCostMonitorStateUpdate,
    state: ShippingCostDetectorContext["state"],
    observationAt: Date,
  ): void {
    if (state?.lastObservationAt && state.lastObservationAt > observationAt) {
      nextState.lastObservationId =
        state.lastObservationId ?? nextState.lastObservationId;
      nextState.lastObservationAt = state.lastObservationAt;
    }
  }

  private findStableMode(costs: number[]): number | null {
    if (costs.length < SHIPPING_COST_MONITOR_RULE.minimumBaselineSamples) {
      return null;
    }

    const counts = new Map<number, number>();
    for (const cost of costs) {
      counts.set(cost, (counts.get(cost) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const winner = sorted[0];
    if (!winner || sorted[1]?.[1] === winner[1]) return null;

    const ratio = winner[1] / costs.length;
    return ratio >= SHIPPING_COST_MONITOR_RULE.minimumModeRatio
      ? winner[0]
      : null;
  }

  private resolveCauseHint(
    context: ShippingCostDetectorContext,
  ): ShippingCostCauseHint {
    const previousPackage = context.previousPackage;
    const currentPackage = context.currentPackage;
    if (previousPackage && currentPackage) {
      if (
        this.changed(previousPackage.weightGrams, currentPackage.weightGrams)
      ) {
        return ShippingCostCauseHint.WEIGHT;
      }
      if (this.packageDimensionsChanged(previousPackage, currentPackage)) {
        return ShippingCostCauseHint.PACKAGE_DIMENSIONS;
      }
    }

    const previousDiscount =
      context.recentEligibleCosts[0]?.sellerDiscountSignature ?? null;
    if (
      previousDiscount !== null &&
      context.observation.sellerDiscountSignature !== null &&
      previousDiscount !== context.observation.sellerDiscountSignature
    ) {
      return ShippingCostCauseHint.DISCOUNT;
    }

    return ShippingCostCauseHint.UNKNOWN;
  }

  private packageDimensionsChanged(
    before: ShippingPackageSnapshotView,
    after: ShippingPackageSnapshotView,
  ): boolean {
    return (
      this.changed(before.heightMm, after.heightMm) ||
      this.changed(before.widthMm, after.widthMm) ||
      this.changed(before.lengthMm, after.lengthMm)
    );
  }

  private changed(before: number | null, after: number | null): boolean {
    return before !== null && after !== null && before !== after;
  }

  private fingerprint(
    monitorKey: string,
    baselineCents: number,
    candidateCents: number,
    observationId: string,
  ): string {
    return createHash("sha256")
      .update(
        [
          monitorKey,
          baselineCents,
          candidateCents,
          observationId,
          SHIPPING_COST_MONITOR_RULE.version,
        ].join(":"),
      )
      .digest("hex");
  }
}
