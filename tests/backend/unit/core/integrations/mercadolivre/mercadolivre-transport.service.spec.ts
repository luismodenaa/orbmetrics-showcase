import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import axios, { type AxiosResponse } from "axios";
import { MercadoLivreTransportService } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre-transport.service";

const target = "https://marketplace.example/items";

describe("MercadoLivreTransportService", () => {
  it("usa a conexão direta para todos os métodos e registra a resposta", async (t) => {
    const exchanges: Array<{ requestName: string; responseStatus: number }> = [];
    const transport = new MercadoLivreTransportService({
      async recordApiExchangeSafe(exchange: (typeof exchanges)[number]) {
        exchanges.push(exchange);
      },
    } as never);
    const response = { status: 200, data: {} } as AxiosResponse;
    const requests = {
      get: t.mock.method(axios, "get", async () => response),
      post: t.mock.method(axios, "post", async () => response),
      put: t.mock.method(axios, "put", async () => response),
      delete: t.mock.method(axios, "delete", async () => response),
    };
    const body = { name: "Produto fictício" };
    const context = { requestName: "read_item" };

    assert.equal(await transport.get(target, { timeout: 500 }, context), response);
    assert.equal(await transport.post(target, body), response);
    assert.equal(await transport.put(target, body), response);
    assert.equal(await transport.delete(target), response);

    assert.deepEqual(requests.get.mock.calls[0].arguments, [
      target, { timeout: 500, proxy: false },
    ]);
    assert.deepEqual(requests.post.mock.calls[0].arguments, [
      target, body, { timeout: 30_000, proxy: false },
    ]);
    assert.deepEqual(requests.put.mock.calls[0].arguments, [
      target, body, { timeout: 30_000, proxy: false },
    ]);
    assert.deepEqual(requests.delete.mock.calls[0].arguments, [
      target, { timeout: 30_000, proxy: false },
    ]);
    assert.deepEqual(exchanges.map((record) => [
      record.requestName, record.responseStatus,
    ]), [["read_item", 200], ["ml_post", 200], ["ml_put", 200], ["ml_delete", 200]]);
  });

  it("preserva um erro 429 e registra o status para o chamador tratar o retry", async (t) => {
    const error = Object.assign(new Error("Limite atingido"), {
      isAxiosError: true,
      response: { status: 429, headers: {}, data: {} },
    });
    const exchanges: Array<{ responseStatus: number }> = [];
    const transport = new MercadoLivreTransportService({
      async recordApiExchangeSafe(exchange: (typeof exchanges)[number]) {
        exchanges.push(exchange);
      },
    } as never);
    t.mock.method(axios, "get", async () => { throw error; });

    await assert.rejects(
      transport.get(target, {}, { requestName: "read_item" }),
      (caught) => caught === error,
    );
    assert.equal(exchanges[0]?.responseStatus, 429);
  });
});
