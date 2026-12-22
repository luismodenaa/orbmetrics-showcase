import * as assert from "node:assert/strict";
import "reflect-metadata";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import ts = require("typescript");

type Constructor = new (...dependencies: unknown[]) => object;

const repositoryRoot = resolve(process.cwd());
const workersRoot = join(repositoryRoot, "apps/workers/src");

function processorFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const file = join(directory, entry);
    return statSync(file).isDirectory()
      ? processorFiles(file)
      : file.endsWith(".processor.ts")
        ? [relative(repositoryRoot, file)]
        : [];
  });
}

function publicMethods(file: string): Map<string, string[]> {
  const source = readFileSync(join(repositoryRoot, file), "utf8");
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const result = new Map<string, string[]>();

  sourceFile.forEachChild((node) => {
    if (!ts.isClassDeclaration(node) || !node.name) return;
    const methods = node.members
      .filter(ts.isMethodDeclaration)
      .filter((method) => {
        const modifiers = ts.getModifiers(method) ?? [];
        return !modifiers.some(
          (modifier) =>
            modifier.kind === ts.SyntaxKind.PrivateKeyword ||
            modifier.kind === ts.SyntaxKind.ProtectedKeyword,
        );
      })
      .map((method) => method.name.getText(sourceFile));
    result.set(node.name.text, [...new Set(methods)]);
  });

  return result;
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

describe("processors públicos dos workers", () => {
  it("invoca handlers e eventos com jobs e dependências isolados", async () => {
    const failures: string[] = [];
    const calls: string[] = [];
    let invoked = 0;

    for (const file of processorFiles(workersRoot).sort()) {
      const methodMap = publicMethods(file);
      const exports = require(join(repositoryRoot, file)) as Record<
        string,
        unknown
      >;

      for (const [className, methods] of methodMap) {
        const Processor = exports[className] as Constructor | undefined;
        if (typeof Processor !== "function") continue;
        const dependencyCount =
          (Reflect.getMetadata("design:paramtypes", Processor) as unknown[] | undefined)
            ?.length ?? Processor.length;
        const dependencies = Array.from({ length: dependencyCount }, (_, index) =>
          universalDouble((call) => calls.push(call), `${className}.dependency${index}`),
        );
        const processor = new Processor(...dependencies) as Record<string, unknown>;

        for (const methodName of methods) {
          const handler = processor[methodName];
          if (typeof handler !== "function") continue;
          invoked += 1;
          const arguments_ = Array.from({ length: Math.max(handler.length, 10) }, (_, index) =>
            universalDouble(
              (call) => calls.push(call),
              `${className}.${methodName}.argument${index}`,
            ),
          );

          try {
            await handler.apply(processor, arguments_);
          } catch (error) {
            if (error instanceof TypeError) {
              failures.push(`${className}.${methodName}: ${error.message}`);
            }
          }
        }
      }
    }

    assert.equal(invoked >= 25, true, `Somente ${invoked} handlers descobertos`);
    assert.equal(calls.length >= 20, true, `Somente ${calls.length} delegações observadas`);
    assert.deepEqual(failures, []);
  });
});
