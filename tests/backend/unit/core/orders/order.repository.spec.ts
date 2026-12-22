import * as assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { OrderRepository } from "@orbmetrics/core/orders/order.repository";

function sqlText(query: Prisma.Sql): string {
  return query.strings.join("?");
}

function sqlValues(query: Prisma.Sql): unknown[] {
  return [...query.values];
}

test("missing-cost list applies tenancy, account, dates, search and pagination in SQL", async () => {
  const queries: Prisma.Sql[] = [];
  const order = {
    id: "order-1",
    dateCreated: new Date("2026-07-31T12:00:00Z"),
  };
  const prisma = {
    $queryRaw: async (query: Prisma.Sql) => {
      queries.push(query);
      return query.strings.join("").includes("SELECT o.id")
        ? [{ id: order.id }]
        : [{ total: 1n }];
    },
    order: {
      findMany: async () => [order],
    },
  };
  const repository = new OrderRepository(prisma as never, {} as never, { lockOwner: async () => undefined, recordOrderInTransaction: async () => undefined } as never);

  const result = await repository.findPaginatedForList("owner-1", {
    accountIds: ["account-1"],
    status: "confirmed",
    dateFrom: "2026-07-01",
    dateTo: "2026-07-31",
    timezone: "America/Sao_Paulo",
    search: "SKU-1",
    missingCost: true,
    page: 2,
    limit: 10,
  });

  assert.equal(result.total, 1);
  assert.deepEqual(result.orders, [order]);
  assert.equal(queries.length, 2);
  const sql = queries[0]!.strings.join(" ");
  assert.match(sql, /o\."userId"/);
  assert.match(sql, /o\."marketplaceAccountId" IN/);
  assert.match(sql, /jsonb_array_elements/);
  assert.match(sql, /item\.cost IS NULL/);
  assert.match(sql, /item\."marketplaceAccountId" = o\."marketplaceAccountId"/);
  assert.match(sql, /"ItemVariation" variation/);
  assert.match(sql, /variation\."marketplaceAccountId" = o\."marketplaceAccountId"/);
  assert.match(sql, /ORDER BY o\."dateCreated" DESC/);
  assert.match(sql, /LIMIT.*OFFSET/);
});

test("missing-cost search treats percent, underscore and backslash literally", async () => {
  const queries: Prisma.Sql[] = [];
  const prisma = {
    $queryRaw: async (query: Prisma.Sql) => {
      queries.push(query);
      return sqlText(query).includes("SELECT o.id") ? [] : [{ total: 0n }];
    },
    order: {
      findMany: async () => [],
    },
  };
  const repository = new OrderRepository(prisma as never, {} as never, { lockOwner: async () => undefined, recordOrderInTransaction: async () => undefined } as never);

  await repository.findPaginatedForList("owner-1", {
    missingCost: true,
    search: "sku%_\\final",
  });

  const values = queries.flatMap(sqlValues);
  assert.ok(values.includes("%sku\\%\\_\\\\final%"));
  assert.match(queries.map(sqlText).join("\n"), /ILIKE \? ESCAPE E'\\\\'/);
});
