import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Readable } from "node:stream";
import { join } from "node:path";
import { StorageService } from "@orbmetrics/core/storage/storage.service";

function createLocalService(values: Record<string, string> = {}) {
  const root = join("/tmp", `orbmetrics-storage-tests-${process.pid}`);
  const config = {
    get: <T>(key: string): T | undefined => (values[key] ?? (
      key === "LOCAL_STORAGE_ROOT" ? root : undefined
    )) as T | undefined,
  };
  return new StorageService(config as never);
}

describe("StorageService", () => {
  it("grava, lê, publica URL e remove Buffer local", async () => {
    const service = createLocalService({ BACKEND_URL: "https://api.example.com" });
    const key = "support/ticket/file.txt";
    await service.uploadFile(key, Buffer.from("conteúdo"), "text/plain");
    const result = await service.downloadFile(key);
    assert.equal(result.body.toString(), "conteúdo");
    assert.equal(result.contentType, "text/plain");
    assert.equal(await service.createDownloadUrl(key, 60),
      "https://api.example.com/storage/local?key=support%2Fticket%2Ffile.txt&expiresInSeconds=60");
    await service.deleteFile(key);
    await assert.rejects(service.downloadFile(key), (error) => (error as any).getStatus?.() === 404);
  });

  it("converte Readable e usa fallback de metadata", async () => {
    const service = createLocalService({ PORT: "4444" });
    const key = `stream-${Date.now()}.bin`;
    await service.uploadFile(key, Readable.from(["abc", Buffer.from("def")]), "application/custom");
    assert.equal((await service.downloadFile(key)).body.toString(), "abcdef");
    assert.equal(await service.createDownloadUrl(key),
      `http://localhost:4444/storage/local?key=${key}&expiresInSeconds=3600`);
    assert.equal((service as any).parseLocalContentType(null), "application/octet-stream");
    assert.equal((service as any).parseLocalContentType("invalid"), "application/octet-stream");
    assert.equal((service as any).parseLocalContentType("{}"), "application/octet-stream");
    await service.deleteFile(key);
  });

  it("impede path traversal e expõe erro de configuração remota", async () => {
    const service = createLocalService();
    await assert.rejects(service.uploadFile("../escape", Buffer.from("x"), "text/plain"), /key inválida/);
    (service as any).useLocalStorage = false;
    await assert.rejects(service.uploadFile("file", Buffer.from("x"), "text/plain"), /bucket não configurado/);
    await assert.rejects(service.createUploadUrl("file", "text/plain", 10), /bucket não configurado/);
  });

  it("executa upload, download e delete pelo client remoto", async () => {
    const service = createLocalService();
    const commands: unknown[] = [];
    (service as any).useLocalStorage = false;
    (service as any).bucket = "bucket";
    (service as any).client = {
      send: async (command: unknown) => {
        commands.push(command);
        if ((command as any).constructor.name === "GetObjectCommand") {
          return {
            Body: { transformToByteArray: async () => Uint8Array.from([65, 66]) },
            ContentType: undefined,
          };
        }
        return {};
      },
    };
    await service.uploadFile("remote.txt", Buffer.from("AB"), "text/plain");
    assert.deepEqual(await service.downloadFile("remote.txt"), {
      body: Buffer.from("AB"), contentType: "application/octet-stream",
    });
    await service.deleteFile("remote.txt");
    assert.deepEqual(commands.map((command) => (command as any).constructor.name), [
      "PutObjectCommand", "GetObjectCommand", "DeleteObjectCommand",
    ]);

    (service as any).client = { send: async () => ({ Body: {} }) };
    await assert.rejects(service.downloadFile("missing"), (error) => (error as any).getStatus?.() === 404);
    (service as any).client = undefined;
    await assert.rejects(service.downloadFile("missing"), /client não configurado/);
  });
});
