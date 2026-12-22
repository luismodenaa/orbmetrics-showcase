import { closeSync, constants, fstatSync, fsyncSync, openSync, writeSync } from "node:fs";
import { OperationalAuditRecord } from "./operational-audit";

/** Dedicated bounded local audit journal; no database writes or sensitive request bodies. */
export function createOperationalAuditSink(path: string, maxBytes = 16 * 1024 * 1024) {
  if (!path || !Number.isSafeInteger(maxBytes) || maxBytes < 1024) {
    throw new Error("Operational audit path is required");
  }
  const fd = openSync(
    path,
    constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW,
    0o600,
  );
  const stat = fstatSync(fd);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) {
    closeSync(fd);
    throw new Error("Operational audit permissions must be private");
  }
  let closed = false;
  return {
    record(entry: OperationalAuditRecord) {
      if (closed) {
        throw new Error("Audit closed");
      }
      const line = Buffer.from(JSON.stringify(entry) + "\n");
      if (line.length > 2048 || fstatSync(fd).size + line.length > maxBytes) {
        throw new Error("Audit capacity exceeded");
      }
      let written = 0;
      while (written < line.length) {
        const bytes = writeSync(fd, line, written, line.length - written);
        if (bytes <= 0) {
          throw new Error("Audit write failed");
        }
        written += bytes;
      }
      fsyncSync(fd);
    },
    close() {
      if (!closed) {
        closed = true;
        closeSync(fd);
      }
    },
  };
}
