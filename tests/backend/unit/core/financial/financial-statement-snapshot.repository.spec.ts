import * as assert from "node:assert/strict";
import { it } from "node:test";
import { Prisma } from "@prisma/client";
import { FinancialStatementSnapshotRepository } from "@orbmetrics/core/financial/financial-statement-snapshot.repository";

it("AC-FIN-03 não converte P2002 de outra constraint em conflito benigno", async () => {
  const error = new Prisma.PrismaClientKnownRequestError("unique failed", {
    code: "P2002",
    clientVersion: "test",
    meta: { target: ["unrelatedColumn"] },
  });
  let winnerRead = false;
  const repository = new FinancialStatementSnapshotRepository({
    financialStatementSnapshot: {
      create: async () => {
        throw error;
      },
      findFirst: async () => {
        winnerRead = true;
        return null;
      },
    },
  } as never);

  await assert.rejects(
    repository.upsertByScope({
      marketplaceAccountId: null,
      statementJson: {},
    } as never),
    error,
  );
  assert.equal(winnerRead, false);
});
