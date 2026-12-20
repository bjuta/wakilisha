import fs from "node:fs";
import ts from "typescript";

function fail(message) {
  console.error(`STOP: ${message}`);
  process.exit(1);
}

function arg(name) {
  const index = process.argv.indexOf(name);
  if (
    index === -1 ||
    !process.argv[index + 1]
  ) {
    fail(`Missing required argument ${name}`);
  }
  return process.argv[index + 1];
}

function extractPostgrestVersion(text, label) {
  const matches = [
    ...text.matchAll(
      /PostgrestVersion:\s*"([^"]+)"/g,
    ),
  ];

  if (matches.length !== 1) {
    fail(
      `${label} must contain exactly one __InternalSupabase.PostgrestVersion field. Found ${matches.length}.`,
    );
  }

  return matches[0][1];
}

function replacePostgrestVersion(
  text,
  version,
  label,
) {
  extractPostgrestVersion(text, label);

  return text.replace(
    /PostgrestVersion:\s*"[^"]+"/,
    `PostgrestVersion: "${version}"`,
  );
}

// Compare generated TypeScript structure, independent of formatting and quote style.
// Preserve types, optionality, tuple order and all schema members.
function canonicalGeneratedTypes(text, label) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) fail(`${label} contains invalid TypeScript.`);
  function visit(node) {
    if (ts.isParenthesizedTypeNode(node) || ts.isParenthesizedExpression(node)) {
      return visit(node.type ?? node.expression);
    }
    if (ts.isTypeLiteralNode(node) || ts.isObjectLiteralExpression(node)) {
      const members = [];
      const other = [];
      const database = ts.isTypeLiteralNode(node) &&
        ts.isTypeAliasDeclaration(node.parent) && node.parent.name.text === "Database";
      for (const member of node.members ?? node.properties) {
        if (database && ts.isPropertySignature(member) && member.name.text === "__InternalSupabase") {
          const fields = member.type && ts.isTypeLiteralNode(member.type) ? member.type.members : [];
          if (fields.length !== 1 || !ts.isPropertySignature(fields[0]) ||
              fields[0].name.text !== "PostgrestVersion" ||
              !fields[0].type || !ts.isLiteralTypeNode(fields[0].type) ||
              !ts.isStringLiteral(fields[0].type.literal)) {
            fail(`${label} has unrecognized internal runtime metadata.`);
          }
          continue;
        }
        if (ts.isPropertySignature(member) || ts.isPropertyAssignment(member)) members.push(visit(member));
        else other.push(visit(member));
      }
      members.sort((a, b) => String(a[1]).localeCompare(String(b[1]), "en"));
      return ["ObjectShape", members, other];
    }
    if (ts.isPropertySignature(node) || ts.isPropertyAssignment(node)) {
      const name = node.name;
      if (!ts.isIdentifier(name) && !ts.isStringLiteral(name) && !ts.isNumericLiteral(name)) {
        fail(`${label} contains an unsupported generated property name.`);
      }
      const children = [];
      ts.forEachChild(node, child => { if (child !== name) children.push(visit(child)); });
      return [ts.SyntaxKind[node.kind], name.text, children];
    }
    if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node)) return [ts.SyntaxKind[node.kind], node.text];
    const children = [];
    ts.forEachChild(node, child => { children.push(visit(child)); });
    return [ts.SyntaxKind[node.kind], children];
  }
  return JSON.stringify(visit(source), null, 2) + "\n";
}

const inputPath = arg("--input");
const outputPath = arg("--output");
const normalize =
  process.argv.includes("--normalize");
const runtimeSourceIndex =
  process.argv.indexOf("--runtime-source");
const runtimeSourcePath =
  runtimeSourceIndex === -1
    ? null
    : process.argv[
        runtimeSourceIndex + 1
      ];

if (
  normalize ===
  Boolean(runtimeSourcePath)
) {
  fail(
    "Choose exactly one of --normalize or --runtime-source <file>.",
  );
}

if (!fs.existsSync(inputPath)) {
  fail(`Input file does not exist: ${inputPath}`);
}

const input = fs.readFileSync(
  inputPath,
  "utf8",
);

let result;

if (normalize) {
  result = canonicalGeneratedTypes(input, inputPath);
} else {
  if (
    !runtimeSourcePath ||
    !fs.existsSync(runtimeSourcePath)
  ) {
    fail(
      `Runtime source file does not exist: ${runtimeSourcePath ?? "<missing>"}`,
    );
  }

  const runtimeSource = fs.readFileSync(
    runtimeSourcePath,
    "utf8",
  );
  const runtimeVersion =
    extractPostgrestVersion(
      runtimeSource,
      runtimeSourcePath,
    );

  result = replacePostgrestVersion(
    input,
    runtimeVersion,
    inputPath,
  );
}

fs.writeFileSync(
  outputPath,
  result,
  "utf8",
);
