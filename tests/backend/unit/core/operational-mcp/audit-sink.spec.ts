import * as assert from "node:assert/strict";
import { chmodSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createOperationalAuditSink } from "../../../../../apps/operational-mcp/src/audit/audit-sink";
import type { OperationalAuditRecord } from "../../../../../apps/operational-mcp/src/audit/operational-audit";

function record(outcome: OperationalAuditRecord["outcome"], tool: OperationalAuditRecord["tool"] = "system_health"): OperationalAuditRecord {
  return { observedAt: "2026-11-06T12:00:00.000Z", credentialId: "synthetic-credential", tool,
    durationMs: 12, filterDigest: "a".repeat(64), resultCount: 1, outcome };
}

it("cria journal privado, acrescenta JSONL durável legível e fecha idempotentemente", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-"));
  try {
    const path = join(directory, "audit.jsonl");
    const sink = createOperationalAuditSink(path);
    sink.record(record("STARTED"));
    sink.record(record("SUCCESS"));
    const mode = statSync(path).mode & 0o777;
    assert.equal(mode, 0o600);
    sink.close();
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 2);
    assert.deepEqual(lines.map(line => JSON.parse(line)), [record("STARTED"), record("SUCCESS")]);
    sink.close();
    assert.throws(() => sink.record(record("FAILED")), /Audit closed/);
    assert.equal(readFileSync(path, "utf8").trimEnd().split("\n").length, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
it("recusa capacidade excedida sem acrescentar bytes além do limite", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-cap-"));
  try {
    const path = join(directory, "audit.jsonl");
    const sink = createOperationalAuditSink(path, 1024);
    sink.record({ ...record("SUCCESS"), credentialId: "c".repeat(650) });
    const sizeBefore = statSync(path).size;
    assert.ok(sizeBefore <= 1024);
    assert.throws(() => sink.record(record("SUCCESS")), /Audit capacity exceeded/);
    assert.equal(statSync(path).size, sizeBefore);
    sink.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("recusa arquivo preexistente permissivo sem truncar ou reescrever seu conteúdo", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-mode-"));
  try {
    const path = join(directory, "permissive.jsonl");
    writeFileSync(path, "synthetic-existing-data\n", { mode: 0o600 });
    chmodSync(path, 0o644);
    assert.throws(() => createOperationalAuditSink(path), /permissions must be private/);
    assert.equal(readFileSync(path, "utf8"), "synthetic-existing-data\n");
    assert.equal(statSync(path).mode & 0o077, 0o044);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("recusa symlink com O_NOFOLLOW e não altera o destino", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-link-"));
  try {
    const target = join(directory, "target.jsonl");
    const link = join(directory, "audit.jsonl");
    writeFileSync(target, "synthetic-target\n", { mode: 0o600 });
    symlinkSync(target, link);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.throws(() => createOperationalAuditSink(link));
    assert.equal(readFileSync(target, "utf8"), "synthetic-target\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("valida parâmetros antes de criar qualquer arquivo de auditoria", () => {
  const directory = mkdtempSync(join(tmpdir(), "orb-mcp-audit-invalid-"));
  try {
    assert.throws(() => createOperationalAuditSink(""), /path is required/);
    assert.throws(() => createOperationalAuditSink(join(directory, "too-small.jsonl"), 1), /path is required/);
    assert.throws(() => createOperationalAuditSink(join(directory, "unsafe-cap.jsonl"), Number.MAX_SAFE_INTEGER + 1), /path is required/);
    assert.deepEqual(readdirSync(directory), []);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

it("rejects a non-regular destination before writing", () => {
  assert.throws(() => createOperationalAuditSink("/dev/null"), /permissions must be private/);
});
