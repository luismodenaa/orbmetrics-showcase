import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InAppAnnouncementAudience, InAppAnnouncementStatus } from "@prisma/client";
import { InAppAnnouncementService } from "@orbmetrics/core/in-app-announcements/in-app-announcement.service";
import { SchedulerExecutionRunnerService } from "@orbmetrics/core/scheduler-executions/scheduler-execution-runner.service";
import { CacheService } from "@orbmetrics/core/cache/cache.service";

const now = new Date("2026-08-21T12:00:00.000Z");
function statusOf(error: unknown) { return (error as any).getStatus?.(); }

describe("InAppAnnouncementService", () => {
  const row = { id: "n", status: InAppAnnouncementStatus.DRAFT, audience: InAppAnnouncementAudience.ALL, eyebrow: null, title: "T", bodyHtml: "<p>B</p>", imageUrl: null, primaryButtonLabel: null, primaryButtonUrl: null, secondaryButtonLabel: null, secondaryButtonUrl: null, publishedAt: null, startsAt: null, endsAt: null };
  function createRepository() {
    let current: any = row; let eligible = true; const calls: any[] = [];
    const repository = {
      listForAdmin: async () => current ? [current] : [], findById: async () => current,
      create: async (_admin: string, input: any) => { calls.push(["create", input]); return row; },
      update: async (...args: any[]) => calls.push(["update", ...args]),
      updateStatus: async (...args: any[]) => calls.push(["status", ...args]),
      findNextForUser: async () => current, isEligibleForUser: async () => eligible,
      recordInteraction: async (...args: any[]) => calls.push(["interaction", ...args]),
      findExistingUserIds: async (ids: string[]) => ids.filter((id) => id !== "missing"),
    };
    return { repository, calls, setCurrent: (value: any) => { current = value; }, setEligible: (value: boolean) => { eligible = value; } };
  }

  it("cria e normaliza conteúdo seguro para todos e selecionados", async () => {
    const state = createRepository(); const service = new InAppAnnouncementService(state.repository as never);
    assert.equal((await service.listForAdmin()).length, 1);
    await service.create("admin", { audience: InAppAnnouncementAudience.ALL, title: " Título ", bodyHtml: '<p>Body</p><script>x</script><a href="https://x.test">X</a>' } as never);
    await service.create("admin", { audience: InAppAnnouncementAudience.SELECTED, userIds: ["u1", "u1", "u2"], eyebrow: " E ", title: "T", bodyHtml: "<strong>B</strong>", imageUrl: "/image", primaryButtonLabel: " Abrir ", primaryButtonUrl: "https://app.test/path", secondaryButtonLabel: "Fechar", secondaryButtonUrl: "/close", startsAt: now, endsAt: new Date(now.getTime() + 1000) } as never);
    assert.equal(state.calls[0][1].bodyHtml.includes("script"), false);
    assert.deepEqual(state.calls[1][1].userIds, ["u1", "u2"]);
  });

  it("rejeita conteúdo, janela, audiência, botão, URL e texto inválidos", async () => {
    const service = new InAppAnnouncementService(createRepository().repository as never);
    const base = { audience: InAppAnnouncementAudience.ALL, title: "T", bodyHtml: "<p>B</p>" };
    const invalid = [
      { ...base, title: " " }, { ...base, title: "x".repeat(121) }, { ...base, bodyHtml: "" },
      { ...base, bodyHtml: "x".repeat(20001) }, { ...base, startsAt: now, endsAt: now },
      { ...base, primaryButtonLabel: "Only" }, { ...base, primaryButtonUrl: "/only" },
      { ...base, imageUrl: "http://unsafe.test" }, { ...base, imageUrl: "https://user:pass@safe.test" },
      { ...base, eyebrow: "x".repeat(81) },
      { ...base, audience: InAppAnnouncementAudience.SELECTED, userIds: [] },
      { ...base, audience: InAppAnnouncementAudience.SELECTED, userIds: Array.from({ length: 501 }, (_, i) => `u${i}`) },
      { ...base, audience: InAppAnnouncementAudience.SELECTED, userIds: ["missing"] },
    ];
    for (const input of invalid) await assert.rejects(service.create("admin", input as never), (error) => statusOf(error) === 400);
    assert.equal(service.sanitizePreview("<a>X</a>").includes('href="#"'), true);
  });

  it("atualiza, transiciona status e trata registros ausentes/arquivados", async () => {
    const state = createRepository(); const service = new InAppAnnouncementService(state.repository as never);
    await service.update("n", { audience: InAppAnnouncementAudience.ALL, title: "T", bodyHtml: "B" } as never);
    for (const [current, next] of [
      [InAppAnnouncementStatus.DRAFT, InAppAnnouncementStatus.PUBLISHED],
      [InAppAnnouncementStatus.PUBLISHED, InAppAnnouncementStatus.PAUSED],
      [InAppAnnouncementStatus.PAUSED, InAppAnnouncementStatus.ARCHIVED],
    ] as const) {
      state.setCurrent({ ...row, status: current, publishedAt: current === InAppAnnouncementStatus.PAUSED ? now : null });
      await service.changeStatus("n", next);
    }
    state.setCurrent({ ...row, status: InAppAnnouncementStatus.ARCHIVED });
    await assert.rejects(service.update("n", { audience: InAppAnnouncementAudience.ALL, title: "T", bodyHtml: "B" } as never), (error) => statusOf(error) === 400);
    await assert.rejects(service.changeStatus("n", InAppAnnouncementStatus.DRAFT), (error) => statusOf(error) === 400);
    state.setCurrent(null);
    await assert.rejects(service.update("n", {} as never), (error) => statusOf(error) === 404);
    await assert.rejects(service.changeStatus("n", InAppAnnouncementStatus.PUBLISHED), (error) => statusOf(error) === 404);
  });

  it("retorna visão do usuário e registra apenas interação elegível", async () => {
    const state = createRepository(); const service = new InAppAnnouncementService(state.repository as never);
    assert.equal((await service.getNextForUser("u"))?.id, "n");
    await service.recordInteraction("n", "u", "displayed");
    state.setEligible(false);
    await assert.rejects(service.recordInteraction("n", "u", "dismissed"), (error) => statusOf(error) === 404);
    state.setCurrent(null);
    assert.equal(await service.getNextForUser("u"), null);
    await assert.rejects(service.create("admin", { audience: InAppAnnouncementAudience.ALL, title: "T", bodyHtml: "B" } as never), (error) => statusOf(error) === 404);
  });
});

describe("SchedulerExecutionRunnerService", () => {
  function state(startError?: unknown) {
    const finishes: any[] = [];
    const service = { start: async (input: any) => { if (startError) throw startError; return { id: "e", startedAt: input.startedAt ?? now }; }, finishSafe: async (...args: any[]) => finishes.push(args) };
    return { runner: new SchedulerExecutionRunnerService(service as never), finishes };
  }
  it("persiste sucesso, falha Error e falha primitiva", async () => {
    const { runner, finishes } = state();
    assert.equal((await runner.run({ schedulerName: "s", metadata: { token: "secret" } }, async () => ({ status: "ok", jobsEnqueued: 2, message: "done", metadata: { value: 1 } }))).status, "ok");
    await assert.rejects(runner.run({ schedulerName: "s" }, async () => { throw new TypeError("failure"); }), /failure/);
    await assert.rejects(runner.run({ schedulerName: "s" }, async () => { throw "offline"; }), (error) => error === "offline");
    assert.equal(finishes.length, 3);
    assert.equal(finishes[1][2].status, "failed");
  });
  it("executa condicional sem checkpoint, com persistência e com falha", async () => {
    const { runner, finishes } = state();
    await runner.runConditionally({ schedulerName: "s" }, async () => ({ status: "skip" }), () => false);
    await runner.runConditionally({ schedulerName: "s" }, async () => ({ status: "done" }), () => true);
    await runner.runConditionally({ schedulerName: "s" }, async () => ({ status: "checkpoint" }), () => false, true);
    await assert.rejects(runner.runConditionally({ schedulerName: "s" }, async () => { throw new Error("failed"); }, () => false), /failed/);
    assert.equal(finishes.length, 3);
  });
  it("preserva operação quando observabilidade não inicia", async () => {
    const { runner, finishes } = state(new Error("db"));
    assert.equal((await runner.run({ schedulerName: "s" }, async () => ({ status: "ok" }))).status, "ok");
    await assert.rejects(runner.run({ schedulerName: "s" }, async () => { throw "failure"; }), (error) => error === "failure");
    assert.equal(finishes.length, 0);
  });
});

describe("CacheService", () => {
  function serviceWith(client: any) { const service = new CacheService(); (service as any).client = client; return service; }
  it("serializa, lê JSON/raw e delega primitivas Redis", async () => {
    const calls: any[] = []; let value: any = '{"a":1}';
    const client = {
      get: async () => value, set: async (...args: any[]) => { calls.push(["set", ...args]); return "OK"; },
      eval: async () => 1, del: async (...args: any[]) => calls.push(["del", ...args]),
      keys: async () => ["a", "b"], incr: async () => 1, expire: async (...args: any[]) => calls.push(["expire", ...args]),
      publish: async () => 3, quit: async () => calls.push(["quit"]),
    };
    const service = serviceWith(client);
    assert.deepEqual(await service.get("k"), { a: 1 }); value = "raw"; assert.equal(await service.get("k"), "raw"); value = null; assert.equal(await service.get("k"), null);
    await service.set("k", { a: 1 }, 10); await service.setPersistent("p", true);
    assert.equal(await service.setIfAbsentRaw("k", "v", 10), true);
    assert.equal(await service.deleteIfMatchesRaw("k", "v"), true);
    assert.equal(await service.expireIfMatchesRaw("k", "v", 10), true);
    await service.del(); await service.del("a"); await service.delPattern("none");
    assert.equal(await service.incr("counter", 10), 1);
    assert.equal(await service.reserveRateLimitSlot("rate", 100), 1);
    assert.equal(await service.publish("channel", { a: 1 }), 3);
    await service.onApplicationShutdown();
    assert.equal(calls.some((call) => call[0] === "expire"), true);
  });
  it("varre cursor, ignora deletes vazios e cobre resultados falsos", async () => {
    let read = 0;
    const service = serviceWith({
      scan: async () => ++read === 1 ? ["1", ["a"]] : ["0", ["b"]],
      keys: async () => [], del: async () => undefined, incr: async () => 2,
      set: async () => null, eval: async () => 0,
    });
    assert.deepEqual(await service.scanKeys("*", 10), ["a", "b"]);
    await service.delPattern("none"); assert.equal(await service.incr("c", 10), 2);
    assert.equal(await service.setIfAbsentRaw("k", "v", 1), false);
    assert.equal(await service.deleteIfMatchesRaw("k", "v"), false);
    assert.equal(await service.expireIfMatchesRaw("k", "v", 1), false);
    assert.equal(await service.reserveRateLimitSlot("r", 10), 0);
  });
});
