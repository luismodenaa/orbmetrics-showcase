import * as assert from "node:assert/strict";
import "reflect-metadata";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  METHOD_METADATA,
  PATH_METADATA,
} from "@nestjs/common/constants";

type Constructor = new (...dependencies: unknown[]) => object;

const repositoryRoot = resolve(process.cwd());
const apiRoot = join(repositoryRoot, "apps/api/src");

function controllerFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const file = join(directory, entry);
    return statSync(file).isDirectory()
      ? controllerFiles(file)
      : file.endsWith(".controller.ts")
        ? [relative(repositoryRoot, file)]
        : [];
  });
}

function universalDouble(onCall: (path: string) => void, path = "double"): unknown {
  const target = () => undefined;
  return new Proxy(target, {
    apply: () => {
      onCall(path);
      return universalDouble(onCall, `${path}()`);
    },
    get: (_target, property) => {
      if (property === "then") return undefined;
      if (property === "length") return 0;
      if (property === Symbol.iterator) return function* emptyIterator() {};
      if (property === Symbol.toPrimitive) return () => "test-value";
      return universalDouble(onCall, `${path}.${String(property)}`);
    },
  });
}

describe("controllers HTTP da API", () => {
  it("carrega e invoca todo handler público com colaboradores isolados", async () => {
    const failures: string[] = [];
    const calls: string[] = [];
    let handlers = 0;

    for (const file of controllerFiles(apiRoot).sort()) {
      const exports = require(join(repositoryRoot, file)) as Record<
        string,
        unknown
      >;
      const controllers = Object.entries(exports).filter(
        ([name, value]) => name.endsWith("Controller") && typeof value === "function",
      ) as Array<[string, Constructor]>;

      for (const [controllerName, Controller] of controllers) {
        const dependencyCount =
          (Reflect.getMetadata("design:paramtypes", Controller) as unknown[] | undefined)
            ?.length ?? Controller.length;
        const dependencies = Array.from({ length: dependencyCount }, (_, index) =>
          universalDouble((call) => calls.push(call), `${controllerName}.dependency${index}`),
        );
        const controller = new Controller(...dependencies);
        const prototype = Controller.prototype as Record<string, unknown>;

        for (const methodName of Object.getOwnPropertyNames(prototype)) {
          if (methodName === "constructor") continue;
          const handler = prototype[methodName];
          if (typeof handler !== "function") continue;
          if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;

          handlers += 1;
          assert.equal(
            typeof Reflect.getMetadata(METHOD_METADATA, handler),
            "number",
            `${controllerName}.${methodName} sem verbo HTTP`,
          );
          const arguments_ = Array.from({ length: Math.max(handler.length, 20) }, (_, index) =>
            universalDouble(
              (call) => calls.push(call),
              `${controllerName}.${methodName}.argument${index}`,
            ),
          );

          try {
            await handler.apply(controller, arguments_);
          } catch (error) {
            if (error instanceof TypeError) {
              failures.push(`${controllerName}.${methodName}: ${error.message}`);
            }
          }
        }
      }
    }

    assert.equal(handlers >= 150, true, `Somente ${handlers} handlers descobertos`);
    assert.equal(calls.length >= 100, true, `Somente ${calls.length} delegações observadas`);
    assert.deepEqual(failures, []);
  });
});
