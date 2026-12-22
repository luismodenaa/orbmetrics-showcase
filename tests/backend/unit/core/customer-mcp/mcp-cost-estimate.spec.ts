import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { costEstimateNote, describeCostEstimate } from "@orbmetrics/core/customer-mcp/helpers/mcp-cost-estimate";

const base = { rows: 4, withEstimate: 4, withBasis: 4, withComputedAt: 4, bases: ["CURRENT_REGISTERED_UNIT_COST"], computedAtFrom: new Date("2026-11-01T00:00:00.000Z"), computedAtTo: new Date("2026-11-02T00:00:00.000Z") };

describe("cost estimate description", () => {
  it("is complete only when every row has the estimate, its basis and its instant", () => {
    const full = describeCostEstimate(base);
    assert.deepEqual([full.complete, full.rowsWithoutEstimate, full.rowsWithoutBasis, full.rowsWithoutInstant], [true, 0, 0, 0]);
    for (const partial of [{ withEstimate: 3 }, { withBasis: 3 }, { withComputedAt: 3 }, { rows: 5 }]) {
      assert.equal(describeCostEstimate({ ...base, ...partial }).complete, false, JSON.stringify(partial));
    }
    assert.equal(describeCostEstimate({ ...base, rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [] }).complete, false);
  });

  it("regression: mismatched gaps (row A without instant, row B without basis) are not summarized by a wrong joint count", () => {
    // Both rows have an estimate; A has a basis but no instant, B has an instant but no basis.
    // withBasis = 1 and withComputedAt = 1, so the old "estimates - min(basis, instant)" said 1 row, while BOTH rows lack something.
    const mismatched = describeCostEstimate({ ...base, rows: 2, withEstimate: 2, withBasis: 1, withComputedAt: 1 });
    assert.equal("rowsWithoutBasisOrInstant" in mismatched, false);
    assert.deepEqual([mismatched.rowsWithoutBasis, mismatched.rowsWithoutInstant], [1, 1], "exact marginal counts over the same 2 rows");
    assert.equal(mismatched.complete, false);
    assert.equal(mismatched.basisStatus, "partial");
    const note = costEstimateNote(mismatched);
    assert.match(note, /contagens independentes sobre 2 linha\(s\); uma mesma linha pode estar em mais de uma\): 0 sem estimativa, 1 sem base e 1 sem instante/);
    assert.doesNotMatch(note, /sem base ou instante/, "never states a joint number the source cannot prove");
  });

  it("the counts share one universe and are never subtracted across universes", () => {
    const partial = describeCostEstimate({ ...base, rows: 5, withEstimate: 3, withBasis: 4, withComputedAt: 2 });
    assert.deepEqual([partial.rowsConsidered, partial.rowsWithoutEstimate, partial.rowsWithoutBasis, partial.rowsWithoutInstant], [5, 2, 1, 3]);
  });

  it("a basis present in only some rows is partial, none is unknown; the interval is never invented", () => {
    assert.equal(describeCostEstimate({ ...base, withBasis: 2 }).basisStatus, "partial");
    const legacy = describeCostEstimate({ ...base, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null });
    assert.deepEqual([legacy.basisStatus, legacy.cmvComputedAtFrom, legacy.rowsWithoutBasis, legacy.rowsWithoutInstant, legacy.complete], ["unknown", null, 4, 4, false]);
    assert.match(costEstimateNote(legacy), /Base desconhecida; instante da apuração desconhecido/);
  });

  it("no estimate at all (rows exist, every estimate is null) is incomplete and its note does not claim better coverage", () => {
    const none = describeCostEstimate({ ...base, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null });
    assert.deepEqual([none.rowsWithoutEstimate, none.complete, none.basisStatus], [4, false, "unknown"]);
    assert.match(costEstimateNote(none), /4 sem estimativa, 4 sem base e 4 sem instante da apuração/);
    const empty = describeCostEstimate({ ...base, rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null });
    assert.match(costEstimateNote(empty), /Nenhuma apuração de custo encontrada no escopo/);
    assert.doesNotMatch(costEstimateNote(empty), /custos ficam null/);
  });

  it("a real zero estimate counts as an estimate and keeps the metadata complete", () => {
    // A zero cost is a proven value: it has its estimate, basis and instant like any other row.
    const zero = describeCostEstimate({ ...base, rows: 1, withEstimate: 1, withBasis: 1, withComputedAt: 1 });
    assert.deepEqual([zero.complete, zero.rowsWithoutEstimate], [true, 0]);
    assert.doesNotMatch(costEstimateNote(zero), /Cobertura parcial/);
  });

  it("every state carries the universe sentence and the machine-readable scope", () => {
    const windows = [
      base,
      { ...base, withEstimate: 3 },
      { ...base, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null },
      { ...base, rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null },
    ];
    for (const window of windows) {
      const metadata = describeCostEstimate(window);
      assert.equal(metadata.coverageScope, "EFFECTIVE_ACCOUNTS_X_PERIOD");
      const note = costEstimateNote(metadata);
      assert.match(note, /TODAS as contas autorizadas efetivas × o período consultado, e podem incluir outros itens e campanhas fora desta página ou deste detalhe/);
      assert.match(note, /não a todos os dias de Ads/);
    }
  });

  it("the empty-scope note leaves the values alone: it neither forces null nor presumes there were no sales", () => {
    const note = costEstimateNote(describeCostEstimate({ ...base, rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null }));
    assert.match(note, /Isso não prova que não houve vendas e não altera os valores devolvidos: unidades sem estimativa ficam null e itens sem unidades mantêm custo 0/);
    assert.doesNotMatch(note, /os custos ficam null/);
  });

  it("always names the method as an estimate", () => {
    assert.equal(describeCostEstimate(base).method, "ESTIMATED_FROM_REGISTERED_UNIT_COST_AT_COMPUTATION");
    assert.match(costEstimateNote(describeCostEstimate(base)), /não do custo realizado nem histórico/);
  });
});
