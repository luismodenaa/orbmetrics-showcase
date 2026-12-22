import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeBrazilStateCode } from "@orbmetrics/core/shared/utils/brazil-state.utils";

describe("normalizeBrazilStateCode", () => {
  it("normaliza siglas, IDs de provedor e nomes com acento", () => {
    assert.equal(normalizeBrazilStateCode("sp"), "SP");
    assert.equal(normalizeBrazilStateCode("BR-RJ"), "RJ");
    assert.equal(normalizeBrazilStateCode("São Paulo"), "SP");
    assert.equal(normalizeBrazilStateCode("Espírito Santo"), "ES");
  });

  it("usa o próximo candidato válido e recusa valores não estaduais", () => {
    assert.equal(normalizeBrazilStateCode("", "Minas Gerais"), "MG");
    assert.equal(normalizeBrazilStateCode("Brasil", "Sudeste"), null);
    assert.equal(normalizeBrazilStateCode(undefined, null), null);
  });
});
