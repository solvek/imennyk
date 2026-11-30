// Usage: pnpm gortach [--root <folder of cases>] [--workspace <folder>] [--port 8090] [--ssh user@host]
// Without --root it shows the cases of the workspace it runs in, or of the current folder.
import { hostname, userInfo } from "node:os";
import { parseArgs } from "node:util";
import { folderCatalog, workspaceCatalog } from "../workspace/fs.ts";
import { localWorkspace } from "../workspace/local.ts";
import { startGortach } from "./server.ts";
import { startupMessage } from "./startup.ts";

const { values } = parseArgs({
  options: {
    root: { type: "string" },
    workspace: { type: "string" },
    port: { type: "string", default: "8090" },
    ssh: { type: "string" },
  },
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error(`--port must be an integer from 0 to 65535, got ${values.port}`);
}

const workspace = values.root === undefined ? localWorkspace(values.workspace) : undefined;
const catalog =
  workspace === undefined ? folderCatalog(values.root ?? ".") : workspaceCatalog(workspace);

// Only the local address: the application has no sign-in, so it is reached through a tunnel.
const gortach = await startGortach({ catalog, port, host: "127.0.0.1" });
console.log(
  startupMessage({
    port: gortach.port,
    ssh: values.ssh ?? `${userInfo().username}@${hostname()}`,
  }),
);
