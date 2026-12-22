import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { CacheService } from "@orbmetrics/core/cache/cache.service";

function serviceWithClient(client: Record<string, unknown>): CacheService {
  const service = new CacheService();
  (service as unknown as { client: Record<string, unknown> }).client = client;
  return service;
}

describe("CACHE-003 | contrato atômico de ownership dos locks", () => {
  it("adquire lock com NX, TTL e token bruto", async () => {
    const set = mock.fn(async () => "OK");
    const service = serviceWithClient({ set });

    const acquired = await service.setIfAbsentRaw(
      "snapshot:lease:account-1",
      "token-owner",
      600,
    );

    assert.equal(acquired, true);
    assert.deepEqual(set.mock.calls[0]?.arguments, [
      "snapshot:lease:account-1",
      "token-owner",
      "EX",
      600,
      "NX",
    ]);
  });

  it("remove somente quando o token atual pertence ao caller", async () => {
    const evalCommand = mock.fn(async (..._args: unknown[]) => 1);
    const service = serviceWithClient({ eval: evalCommand });

    const deleted = await service.deleteIfMatchesRaw(
      "snapshot:lease:account-1",
      "token-owner",
    );

    assert.equal(deleted, true);
    const [script, keysCount, key, token] =
      evalCommand.mock.calls[0]!.arguments;
    assert.match(String(script), /redis\.call\("get", KEYS\[1\]\) == ARGV\[1\]/);
    assert.match(String(script), /redis\.call\("del", KEYS\[1\]\)/);
    assert.deepEqual([keysCount, key, token], [
      1,
      "snapshot:lease:account-1",
      "token-owner",
    ]);
  });

  it("renova somente o token proprietário e encaminha o TTL", async () => {
    const evalCommand = mock.fn(async (..._args: unknown[]) => 0);
    const service = serviceWithClient({ eval: evalCommand });

    const renewed = await service.expireIfMatchesRaw(
      "snapshot:lease:account-1",
      "token-not-owner",
      600,
    );

    assert.equal(renewed, false);
    const [script, keysCount, key, token, ttl] =
      evalCommand.mock.calls[0]!.arguments;
    assert.match(String(script), /redis\.call\("get", KEYS\[1\]\) == ARGV\[1\]/);
    assert.match(String(script), /redis\.call\("expire", KEYS\[1\], ARGV\[2\]\)/);
    assert.deepEqual([keysCount, key, token, ttl], [
      1,
      "snapshot:lease:account-1",
      "token-not-owner",
      600,
    ]);
  });
});

describe("CACHE-007 | paginação não bloqueante de chaves", () => {
  it("percorre todos os cursores de SCAN sem perder páginas", async () => {
    const scan = mock.fn(async (cursor: string) =>
      cursor === "0"
        ? (["17", ["dashboard:a", "dashboard:b"]] as [string, string[]])
        : (["0", ["dashboard:c"]] as [string, string[]]),
    );
    const service = serviceWithClient({ scan });

    const keys = await service.scanKeys("dashboard:*", 25);

    assert.deepEqual(keys, ["dashboard:a", "dashboard:b", "dashboard:c"]);
    assert.deepEqual(
      scan.mock.calls.map((call) => call.arguments),
      [
        ["0", "MATCH", "dashboard:*", "COUNT", 25],
        ["17", "MATCH", "dashboard:*", "COUNT", 25],
      ],
    );
  });
});
