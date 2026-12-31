// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  WORKSPACE_FILE,
  require_dist,
  setWorkspaceCredit
} from "./chunk-BKV6X7B2.mjs";
import {
  __toESM,
  external_exports
} from "./chunk-IVKJXUEN.mjs";

// src/credits/local.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join as join2 } from "node:path";

// src/credits/operator.ts
var import_yaml = __toESM(require_dist(), 1);
import { join } from "node:path";
var Operator = external_exports.object({
  /** A line of Markdown: a name, a link or a `mailto:` link. */
  credit: external_exports.string().trim().min(1)
});
function parseOperator(text) {
  return Operator.parse((0, import_yaml.parse)(text));
}
function formatOperator(credit) {
  const operator = Operator.parse({ credit });
  return `# Who runs Imennyk: this line goes into the credits of every run.
${(0, import_yaml.stringify)(operator)}`;
}
function operatorPath(env, home) {
  const explicit = env.IMENNYK_OPERATOR;
  if (explicit !== void 0 && explicit !== "") return explicit;
  const config = env.XDG_CONFIG_HOME;
  return join(
    config !== void 0 && config !== "" ? config : join(home, ".config"),
    "imennyk",
    "operator.yaml"
  );
}
function missingOperatorMessage(path) {
  return `the operator is not set up (${path} is missing). Ask the person who runs the indexing how to credit them (a name, and a link or an e-mail if they wish), then run \`indexing operator --set "[Name](mailto:name@example.org)"\` and try again.`;
}

// src/credits/local.ts
function processOperatorPlace() {
  return { env: process.env, home: homedir() };
}
function localOperatorPath(place = processOperatorPlace()) {
  return operatorPath(place.env, place.home);
}
function creditPath(workspace, place) {
  return workspace === void 0 ? localOperatorPath(place) : join2(workspace.root, WORKSPACE_FILE);
}
function readOperator(workspace, place) {
  const own = workspace?.config.contributor?.credit;
  if (own !== void 0) return own;
  const path = localOperatorPath(place);
  return existsSync(path) ? parseOperator(readFileSync(path, "utf8")).credit : void 0;
}
function requireOperator(workspace, place) {
  const credit = readOperator(workspace, place);
  if (credit === void 0) throw new Error(missingOperatorMessage(creditPath(workspace, place)));
  return credit;
}
function writeOperator(credit, workspace, place) {
  const path = creditPath(workspace, place);
  if (workspace !== void 0) {
    writeFileSync(path, setWorkspaceCredit(readFileSync(path, "utf8"), credit));
    return path;
  }
  const text = formatOperator(credit);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

export {
  localOperatorPath,
  creditPath,
  readOperator,
  requireOperator,
  writeOperator
};
