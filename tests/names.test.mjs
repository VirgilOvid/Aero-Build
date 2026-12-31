// The build accepts a name that nothing defines. It fails only when the rider
// gets there, so check every screen for such names here.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Cannot find name, with and without a suggestion, missing exports, and names
// used above their declaration.
const CODES = new Set([2304, 2305, 2448, 2552, 2614, 2724, 18004]);

test("every name in the screens is defined before it is used", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = readdirSync(root)
    .filter((name) => /\.(jsx|mjs|js)$/.test(name))
    .map((name) => root + name);
  const program = ts.createProgram(files, {
    allowJs: true,
    checkJs: true,
    noEmit: true,
    jsx: ts.JsxEmit.ReactJSX,
    skipLibCheck: true,
    strict: false,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
  });
  const missing = files
    .map((file) => program.getSourceFile(file))
    .flatMap((source) => program.getSemanticDiagnostics(source))
    .filter(({ code }) => CODES.has(code))
    .map(
      ({ file, start, messageText }) =>
        file.fileName.slice(root.length) +
        ":" +
        (file.getLineAndCharacterOfPosition(start).line + 1) +
        " " +
        ts.flattenDiagnosticMessageText(messageText, " "),
    );
  assert.deepEqual(missing, []);
});
