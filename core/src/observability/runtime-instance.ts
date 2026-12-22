import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

const RUNTIME_INSTANCE_ID = `${hostname()}:${process.pid}:${randomUUID()}`;

/**
 * Identidade única por processo. O UUID evita colisão quando um container
 * reinicia e reutiliza o mesmo hostname/PID, preservando a correlação entre
 * heartbeat, jobs e schedulers.
 */
export function runtimeInstanceId(): string {
  return RUNTIME_INSTANCE_ID;
}
