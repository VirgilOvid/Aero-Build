import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";

// A browser has a global `event`, `name` or `open`. A component that forgets one of its
// props with such a name still runs, and shows something wrong.
const MEANT = new Set(
  ("window document navigator location localStorage sessionStorage indexedDB fetch console alert confirm crypto performance screen " +
    "matchMedia getComputedStyle getSelection innerWidth innerHeight devicePixelRatio visualViewport caches self " +
    "setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame queueMicrotask " +
    "addEventListener removeEventListener dispatchEvent reportError structuredClone createImageBitmap atob btoa").split(" "),
);
test("no screen uses a global of the browser by accident", () => {
  const files = [".", "space"].flatMap((dir) =>
    fs.readdirSync(dir).filter((name) => /\.(jsx|js|mjs|tsx)$/.test(name)).map((name) => dir + "/" + name),
  );
  assert.ok(files.length > 80);
  const program = ts.createProgram(files, {
    allowJs: true, noResolve: true, noEmit: true, types: [], jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, lib: ["lib.esnext.d.ts", "lib.dom.d.ts"],
  });
  const checker = program.getTypeChecker();
  const found = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    const visit = (node) => {
      if (ts.isIdentifier(node) && !MEANT.has(node.text)) {
        const { parent } = node;
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return; // CSS.supports
        const symbol = ts.isShorthandPropertyAssignment(parent) ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node);
        const at = symbol?.declarations?.[0];
        // Classes such as Blob and Promise are declared as `declare var Blob: {…}`, with a capital.
        if (at && /^[a-z]/.test(node.text) && at.getSourceFile().fileName.endsWith("lib.dom.d.ts") && (ts.isVariableDeclaration(at) || ts.isFunctionDeclaration(at)))
          found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.deepEqual(found, []);
});
