import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Marketplace, PrismaClient } from "@prisma/client";
import { PostPurchaseRepository } from "@orbmetrics/core/post-purchase/post-purchase.repository";

const url = process.env.TEST_DATABASE_URL!;
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const db2 = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const db3 = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const suffix = randomUUID(), userId = `pp-test-${suffix}`, accountId = `pp-account-${suffix}`;
const newer = new Date("2026-08-21T00:00:00Z"), older = new Date("2026-08-20T00:00:00Z");
const base = { marketplaceAccountId: accountId, userId, marketplace: Marketplace.MERCADO_LIVRE, externalClaimId: "claim", lastUpdated: newer };
const row = { ...base, externalReturnId: "return", orderExternalId: "order", status: "opened" };

describe("PostPurchaseRepository PostgreSQL", () => {
  before(async () => {
    await db.user.create({data:{id:userId,email:`${suffix}@pp.test`,normalizedEmail:`${suffix}@pp.test`,name:"test",password:null}});
    const company = await db.company.create({data:{userId,name:"test",normalizedName:`pp-${suffix}`}});
    await db.marketplaceAccount.create({data:{id:accountId,userId,companyId:company.id,marketplace:Marketplace.MERCADO_LIVRE,externalId:suffix,accessToken:"test",refreshToken:"test",tokenExpiresAt:new Date()}});
  });
  after(async () => { await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect(); await db2.$disconnect(); await db3.$disconnect(); });
  it("rollback, FK, idempotência e ordenação entre conexões", async () => {
    const a = new PostPurchaseRepository(db as never), b = new PostPurchaseRepository(db2 as never);
    await assert.rejects(a.persistClaimWithReturns(base, [{...row, totalQuantity: "invalid" as never}]));
    assert.equal(await db.marketplacePostPurchaseClaim.count({where:{marketplaceAccountId:accountId}}), 0);
    assert.equal(await a.persistClaimWithReturns(base,[row]), true);
    assert.equal(await a.persistClaimWithReturns(base,[row]), true);
    const saved = await db.marketplacePostPurchaseClaim.findFirstOrThrow({where:{marketplaceAccountId:accountId}});
    const returned = await db.marketplaceReturn.findFirstOrThrow({where:{marketplaceAccountId:accountId}});
    assert.equal(returned.postPurchaseClaimId,saved.id); assert.equal(saved.returnsSyncedVersion?.getTime(),newer.getTime());
    assert.equal(await db.marketplaceReturn.count({where:{marketplaceAccountId:accountId}}),1);
    assert.equal(await b.persistClaimWithReturns({...base,lastUpdated:older,status:"old"},[{...row,lastUpdated:older}]),false);
    await Promise.all([a.persistClaimWithReturns({...base,lastUpdated:older},[{...row,lastUpdated:older}]),b.persistClaimWithReturns({...base,lastUpdated:newer},[row])]);
    assert.equal((await db.marketplacePostPurchaseClaim.findFirstOrThrow({where:{marketplaceAccountId:accountId}})).lastUpdated?.getTime(),newer.getTime());
    const second = {...base,externalClaimId:"claim-2"};
    await b.persistClaimWithReturns(second,[{...row,externalClaimId:"claim-2",lastUpdated:older,status:"old"}]);
    assert.equal((await db.marketplaceReturn.findFirstOrThrow({where:{marketplaceAccountId:accountId}})).status,"opened");
    await b.persistClaimWithReturns(second,[{...row,externalClaimId:"claim-2",lastUpdated:null}]);
    assert.equal((await db.marketplacePostPurchaseClaim.findFirstOrThrow({where:{marketplaceAccountId:accountId,externalClaimId:"claim-2"}})).returnsSyncedVersion,null);
    const before = await db.marketplaceReturn.findMany({ where: { marketplaceAccountId: accountId } });
    await assert.rejects(a.persistClaimWithReturns(base,[{...row,userId:"other"}]),/escopo/);
    assert.deepEqual(await db.marketplaceReturn.findMany({ where: { marketplaceAccountId: accountId } }), before);
    const ascending = { ...base, externalClaimId: "ascending" };
    const ascendingRow = { ...row, externalClaimId: "ascending", externalReturnId: "ascending-return" };
    await a.persistClaimWithReturns({ ...ascending, lastUpdated: older, status: "old" }, [{ ...ascendingRow, lastUpdated: older, status: "old" }]);
    await b.persistClaimWithReturns({ ...ascending, status: "new" }, [{ ...ascendingRow, status: "new" }]);
    assert.equal((await db.marketplaceReturn.findFirstOrThrow({ where: { marketplaceAccountId: accountId, externalReturnId: "ascending-return" } })).status, "new");
  });

  it("dois writers aguardam o lock real e continuam após rollback do detentor", async () => {
    const key = `post-purchase:${accountId}`;
    let release!: () => void;
    let acquired!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { acquired = resolve; });
    const holder = db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      acquired();
      await gate;
      throw new Error("forced holder rollback");
    }, { timeout: 10000 });
    const rolledBack = assert.rejects(holder, /forced holder rollback/);
    await ready;
    const claim = { ...base, externalClaimId: "contended" };
    const returned = { ...row, externalClaimId: "contended", externalReturnId: "contended-return" };
    let completed = 0;
    const writes = Promise.all([
      new PostPurchaseRepository(db2 as never).persistClaimWithReturns({ ...claim, lastUpdated: older, status: "old" }, [{ ...returned, lastUpdated: older, status: "old" }]),
      new PostPurchaseRepository(db3 as never).persistClaimWithReturns({ ...claim, status: "new" }, [{ ...returned, status: "new" }]),
    ].map(promise => promise.finally(() => { completed++; })));
    try {
      let waiting = 0;
      const deadline = Date.now() + 2000;
      while (waiting < 2 && Date.now() < deadline) {
        const rows = await db.$queryRaw<Array<{ waiting: number }>>`
          WITH lock_key AS (SELECT hashtextextended(${key}, 0) AS value)
          SELECT count(*)::int AS waiting FROM pg_locks, lock_key
          WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
            AND classid = ((value >> 32) & 4294967295)::oid
            AND objid = (value & 4294967295)::oid
            AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
        waiting = rows[0].waiting;
        if (waiting < 2) await delay(10);
      }
      assert.equal(waiting, 2, "ambas transações devem estar aguardando o advisory lock");
      assert.equal(completed, 0);
    } finally {
      release();
      await rolledBack;
      await writes;
    }
    const saved = await db.marketplacePostPurchaseClaim.findFirstOrThrow({ where: { marketplaceAccountId: accountId, externalClaimId: "contended" } });
    const savedReturn = await db.marketplaceReturn.findFirstOrThrow({ where: { marketplaceAccountId: accountId, externalReturnId: "contended-return" } });
    assert.equal(saved.status, "new");
    assert.equal(saved.returnsSyncedVersion?.getTime(), newer.getTime());
    assert.equal(savedReturn.status, "new");
    assert.equal(savedReturn.postPurchaseClaimId, saved.id);
  });
});
