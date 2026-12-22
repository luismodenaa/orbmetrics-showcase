import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

describe("callback seguro das conexões de marketplace", () => {
  it("não dispara validação Shopee Ads a partir de parâmetros da URL", () => {
    const file = resolve(process.cwd(), "app/dashboard/marketplaces/page.tsx");
    const source = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const callsInsideEffects: string[] = [];

    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "verifyAdsCapabilities"
      ) {
        let parent: ts.Node | undefined = node.parent;
        while (parent) {
          if (
            ts.isCallExpression(parent) &&
            ts.isIdentifier(parent.expression) &&
            parent.expression.text === "useEffect"
          ) {
            callsInsideEffects.push(node.getText(sourceFile));
            break;
          }
          parent = parent.parent;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);

    expect(callsInsideEffects).toEqual([]);
  });
});
