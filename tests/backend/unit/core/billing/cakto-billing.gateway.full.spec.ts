import * as assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { CaktoBillingGateway } from "@orbmetrics/core/billing/cakto-billing.gateway";

function statusOf(error: unknown) { return (error as any).getStatus?.(); }
const previous = { id: process.env.CAKTO_CLIENT_ID, secret: process.env.CAKTO_CLIENT_SECRET, base: process.env.CAKTO_API_BASE_URL };

describe("CaktoBillingGateway", () => {
  before(() => { process.env.CAKTO_CLIENT_ID = "client"; process.env.CAKTO_CLIENT_SECRET = "secret"; process.env.CAKTO_API_BASE_URL = "https://cakto.test/"; });
  after(() => { for (const [key, value] of [["CAKTO_CLIENT_ID", previous.id], ["CAKTO_CLIENT_SECRET", previous.secret], ["CAKTO_API_BASE_URL", previous.base]] as const) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });

  it("mapeia pedido com objetos aninhados, aliases e defaults", async () => {
    const gateway = new CaktoBillingGateway() as any;
    gateway.request = async () => ({ id: 1, status: 2, total_amount: 10, payment_method: { method: "pix" }, paid_at: 3, refunded_at: "refund", chargeback_at: "chargeback", canceled_at: "cancel", updated_at: "update", subscription: { id: 4 }, sck: 5, customer: { name: " User ", email: "u@example.com" }, offer: { id: 6 } });
    const order = await gateway.retrieveOrder("fallback");
    assert.deepEqual({ id: order.id, status: order.status, amount: order.amount, payment: order.paymentMethod, subscription: order.subscriptionId, offer: order.offerId }, { id: "1", status: "2", amount: "10", payment: "pix", subscription: "4", offer: "6" });
    gateway.request = async () => ({});
    assert.deepEqual(await gateway.retrieveOrder("fallback"), { id: "fallback", status: "unknown", amount: null, paymentMethod: null, paidAt: null, refundedAt: null, chargedbackAt: null, canceledAt: null, updatedAt: null, subscriptionId: null, checkoutReference: null, customerName: null, customerEmail: null, offerId: null });
  });

  it("mapeia assinatura, ciclos válidos e limita histórico", async () => {
    const gateway = new CaktoBillingGateway() as any;
    gateway.request = async (path: string) => path.includes("billing-cycles") ? { results: [null, [], {}, { id: "c1", due_date: "2026-09-01", cycle_number: "2", amount: "10", status: "paid", total_attempts: 1, completed_at: "done" }, ...Array.from({ length: 30 }, (_, i) => ({ id: `c${i + 2}`, due_date: "date" }))] } : { id: "sub", status: "active", amount: "20", paymentMethod: { name: "card" }, next_payment_date: "next", paid_payments_quantity: "3", canceled_at: "cancel", updated_at: "update" };
    const subscription = await gateway.retrieveSubscription("fallback");
    assert.equal(subscription.paidPaymentsQuantity, 3); assert.equal(subscription.paymentMethod, "card");
    const cycles = await gateway.listBillingCycles("sub");
    assert.equal(cycles.length, 21); assert.equal(cycles[0].cycleNumber, 2); assert.equal(cycles[1].amount, "0");
  });

  it("preserva valores decimais da API pública nos formatos numérico e textual", async () => {
    const gateway = new CaktoBillingGateway() as any;
    for (const [amount, expected] of [
      [197.25, "197.25"], ["197.00", "197.00"], ["9007199254740993.01", "9007199254740993.01"],
      [1e-7, "0.0000001"], [0, "0"],
    ] as const) {
      gateway.request = async () => ({ amount, results: [{ id: "c1", due_date: "2026-09-01", amount }] });
      assert.equal((await gateway.retrieveOrder("order")).amount, expected);
      assert.equal((await gateway.retrieveSubscription("sub")).amount, expected);
      assert.equal((await gateway.listBillingCycles("sub"))[0]?.amount, expected);
    }
    gateway.request = async () => ({ amount: "invalid", total_amount: "42.10" });
    assert.equal((await gateway.retrieveOrder("order")).amount, "42.10");
    assert.equal((await gateway.retrieveSubscription("sub")).amount, "0");
  });

  it("delega mutações com métodos e corpos corretos", async () => {
    const calls: any[] = []; const gateway = new CaktoBillingGateway() as any; gateway.request = async (...args: any[]) => calls.push(args);
    await gateway.refundOrder("order/1"); await gateway.changePlan("sub/1", "offer"); await gateway.changePaymentMethod("sub", "pix"); await gateway.cancelSubscription("sub");
    assert.deepEqual(calls.map((call) => call[1]?.method), ["POST", "PUT", "POST", "POST"]);
    assert.equal(calls[0][0].includes("order%2F1"), true); assert.equal(calls[3][1].acceptNotFound, true);
  });

  it("normaliza valores auxiliares e todas as mensagens HTTP", () => {
    const gateway = new CaktoBillingGateway() as any;
    assert.deepEqual([gateway.stringValue(" x "), gateway.stringValue(" "), gateway.stringValue(1)], ["x", null, null]);
    assert.deepEqual([gateway.stringOrNumberValue(2), gateway.stringOrNumberValue(Number.NaN)], ["2", null]);
    assert.deepEqual([gateway.numberValue(2), gateway.numberValue("3"), gateway.numberValue("bad"), gateway.numberValue(null)], [2, 3, 0, 0]);
    assert.deepEqual([gateway.recordValue({ a: 1 }), gateway.recordValue([]), gateway.recordValue(null)], [{ a: 1 }, null, null]);
    assert.deepEqual([gateway.paymentMethodValue("pix"), gateway.paymentMethodValue({ type: "card" }), gateway.paymentMethodValue({ method: "pix" }), gateway.paymentMethodValue({ name: "boleto" }), gateway.paymentMethodValue([])], ["pix", "card", "pix", "boleto", null]);
    assert.deepEqual([401, 403, 404, 429, 500, 400].map((code) => gateway.errorMessage(code)), [
      "A Cakto recusou as credenciais ou os escopos da integração.", "A Cakto recusou as credenciais ou os escopos da integração.", "A assinatura não foi encontrada na Cakto.", "A Cakto limitou temporariamente as requisições.", "A Cakto está temporariamente indisponível.", "A Cakto recusou a operação (400).",
    ]);
  });

  it("repete 401, aceita idempotências e trata 204/JSON", async () => {
    const gateway = new CaktoBillingGateway() as any; gateway.getAccessToken = async () => "token"; let cleared = 0; gateway.clearToken = () => { cleared += 1; };
    let responses = [new Response("", { status: 401 }), new Response(null, { status: 204 })];
    mock.method(globalThis, "fetch", async () => responses.shift()!);
    assert.deepEqual(await gateway.request("/path"), {}); assert.equal(cleared, 1); mock.restoreAll();
    for (const [detail, options] of [["Assinatura já cancelada", { acceptAlreadyCanceled: true }], ["refund already requested", { acceptAlreadyRefunded: true }]] as const) {
      mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ detail }), { status: 400, headers: { "Content-Type": "application/json" } }));
      assert.deepEqual(await gateway.request("/path", options), {}); mock.restoreAll();
    }
    mock.method(globalThis, "fetch", async () => new Response("", { status: 404 })); assert.deepEqual(await gateway.request("/path", { acceptNotFound: true }), {}); mock.restoreAll();
    mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } })); assert.deepEqual(await gateway.request("/path", { method: "POST", body: { a: 1 } }), { ok: true }); mock.restoreAll();
  });

  it("traduz transporte, respostas HTTP e detalhes inválidos", async () => {
    const gateway = new CaktoBillingGateway() as any; gateway.getAccessToken = async () => "token";
    mock.method(globalThis, "fetch", async () => { throw new Error("network"); }); await assert.rejects(gateway.request("/path"), (error) => statusOf(error) === 502); mock.restoreAll();
    mock.method(globalThis, "fetch", async () => new Response("invalid", { status: 400 })); await assert.rejects(gateway.request("/path"), /recusou a operação/); mock.restoreAll();
    assert.equal(await gateway.errorDetail(new Response("invalid", { status: 400 })), null);
    assert.equal(await gateway.errorDetail(new Response(JSON.stringify({ message: "m" }), { headers: { "Content-Type": "application/json" } })), "m");
  });

  it("autentica, reutiliza token e valida configuração/provider", async () => {
    const gateway = new CaktoBillingGateway() as any;
    mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ access_token: " token ", expires_in: "3600" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    assert.equal(await gateway.getAccessToken(), "token"); assert.equal(await gateway.getAccessToken(), "token"); mock.restoreAll();
    gateway.clearToken(); delete process.env.CAKTO_CLIENT_ID; assert.equal(gateway.isConfigured(), false); await assert.rejects(gateway.getAccessToken(), (error) => statusOf(error) === 503); process.env.CAKTO_CLIENT_ID = "client";
    mock.method(globalThis, "fetch", async () => { throw new Error("network"); }); await assert.rejects(gateway.authenticate(), /autenticar/); mock.restoreAll();
    mock.method(globalThis, "fetch", async () => new Response("", { status: 403 })); await assert.rejects(gateway.authenticate(), /credenciais/); mock.restoreAll();
    mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ access_token: " " }), { status: 200, headers: { "Content-Type": "application/json" } })); await assert.rejects(gateway.authenticate(), /token inválido/); mock.restoreAll();
    assert.equal(gateway.baseUrl(), "https://cakto.test");
  });
});
