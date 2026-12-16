import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import ts from "typescript";

const fail = (message) => {
  console.error(
    `Admin route build-output audit failed: ${message}`,
  );
  process.exit(1);
};

const distRoot = path.resolve("dist");
const assetsRoot = path.join(distRoot, "assets");
const htmlPath = path.join(distRoot, "index.html");

if (!fs.existsSync(htmlPath)) {
  fail("dist/index.html does not exist");
}

const html = fs.readFileSync(htmlPath, "utf8");

const entryMatch = html.match(
  /<script[^>]+src="(\/assets\/index-[A-Za-z0-9_-]+\.js)"/,
);

if (!entryMatch) {
  fail("the hashed application entry could not be located");
}

const entryPath = entryMatch[1];
const entryFile = path.join(
  distRoot,
  entryPath.replace(/^\//, ""),
);

if (!fs.existsSync(entryFile)) {
  fail(`the application entry does not exist: ${entryPath}`);
}

const entryBuffer = fs.readFileSync(entryFile);
const entrySource = entryBuffer.toString("utf8");
const rawBytes = entryBuffer.byteLength;
const gzipBytes = zlib.gzipSync(entryBuffer).byteLength;

const jsFiles = fs
  .readdirSync(assetsRoot)
  .filter((name) => name.endsWith(".js"));

const adminShellChunks = jsFiles.filter(
  (name) =>
    /^AdminShell-[A-Za-z0-9_-]+\.js$/.test(name),
);

if (rawBytes >= 3_000_000) {
  fail(
    `public entry is ${rawBytes} bytes; expected less than 3000000`,
  );
}

if (gzipBytes >= 750_000) {
  fail(
    `public entry gzip size is ${gzipBytes} bytes; expected less than 750000`,
  );
}

if (jsFiles.length < 20) {
  fail(
    `only ${jsFiles.length} JavaScript chunks were emitted; Admin Studio may have collapsed into the public entry`,
  );
}

if (adminShellChunks.length < 1) {
  fail(
    "no separate AdminShell chunk was emitted",
  );
}


function parseJavaScript(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw Error("Compiled JS parse failed: " + file);
  return ast;
}
function literal(node) {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}
function keyName(node) {
  return node && ts.isIdentifier(node) ? node.text : literal(node);
}
function hasLoadingElement(ast) {
  const required = new Map([["role","status"],["aria-live","polite"],["aria-label","Loading WAKILISHA"],["className","wk-startup-state"]]);
  let found = false;
  function visit(n) {
    if (ts.isCallExpression(n) && literal(n.arguments[0]) === "div" && n.arguments[1] && ts.isObjectLiteralExpression(n.arguments[1])) {
      const props = new Map(); let valid = true;
      for (const prop of n.arguments[1].properties) {
        // No spread or computed property may override the required props.
        if (!ts.isPropertyAssignment(prop)) { valid = false; break; }
        const key = keyName(prop.name);
        if (key === undefined || props.has(key)) { valid = false; break; }
        props.set(key, literal(prop.initializer));
      }
      if (valid && [...required].every(([key,value]) => props.get(key) === value)) found = true;
    }
    ts.forEachChild(n,visit);
  }
  visit(ast); return found;
}
function staticSpecifiers(ast) {
  return ast.statements.filter(n => ts.isImportDeclaration(n) || ts.isExportDeclaration(n)).map(n => literal(n.moduleSpecifier)).filter(x => x !== undefined);
}

// The source audit separately proves this is the App Suspense fallback. Here
// verify a compiled div call carrying the same four exact props; minifier
// quote style and property order are irrelevant. Inspect only the entry's
// statically reachable local JS modules, never arbitrary lazy chunks.
const loadingBoundaryFiles = [];
const visitedLoadingModules = new Set();
const queueLoadingModules = [entryFile];
while (queueLoadingModules.length) {
  const file = path.resolve(queueLoadingModules.pop());
  if (visitedLoadingModules.has(file)) continue;
  if (!file.startsWith(assetsRoot + path.sep) || !file.endsWith(".js")) fail("Invalid static loading-boundary module path");
  visitedLoadingModules.add(file);
  const ast = parseJavaScript(file, fs.readFileSync(file,"utf8"));
  if (hasLoadingElement(ast)) loadingBoundaryFiles.push(path.basename(file));
  for (const specifier of staticSpecifiers(ast)) {
    if (specifier.startsWith("./") || specifier.startsWith("../")) queueLoadingModules.push(path.resolve(path.dirname(file),specifier));
    else if (specifier.startsWith("/assets/")) queueLoadingModules.push(path.join(distRoot,specifier.slice(1)));
  }
}
if (loadingBoundaryFiles.length) console.log("Compiled accessible loading boundary: " + loadingBoundaryFiles.join(", "));

if (!loadingBoundaryFiles.length) {
  fail(
    "the accessible lazy-route loading boundary is missing from the entry",
  );
}

console.log(
  [
    "Admin route build-output audit passed.",
    `Entry: ${entryPath}`,
    `Raw bytes: ${rawBytes}`,
    `Gzip bytes: ${gzipBytes}`,
    `JavaScript chunks: ${jsFiles.length}`,
    `Admin shell chunks: ${adminShellChunks.length}`,
  ].join("\n"),
);
