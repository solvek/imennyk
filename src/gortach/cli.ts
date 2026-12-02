// Usage: pnpm gortach [--root <folder of cases>] [--workspace <folder>] [--port 8090] [--ssh user@host]
// Without --root it shows the cases of the workspace it runs in, or of the current folder.
// The arguments are read by command.ts; this file only wires them to the process.
import { hostname, userInfo } from "node:os";
import { dirname } from "node:path";
import { diskIndexStore } from "../search/fs.ts";
import { folderCatalog, workspaceCatalog } from "../workspace/fs.ts";
import { localWorkspace } from "../workspace/local.ts";
import { GORTACH_HELP, parseGortachArgs } from "./command.ts";
import { startGortach } from "./server.ts";
import { startupMessage } from "./startup.ts";

const args = parseGortachArgs(process.argv.slice(2));
if (args.kind === "help") {
  console.log(GORTACH_HELP);
} else if (args.kind === "error") {
  console.error(`gortach: ${args.message}\n\n${GORTACH_HELP}`);
  process.exitCode = 2;
} else {
  const workspace = args.root === undefined ? localWorkspace(args.workspace) : undefined;
  const catalog =
    workspace === undefined ? folderCatalog(args.root ?? ".") : workspaceCatalog(workspace);
  // The index of a case lies beside its bank, as the command `search` keeps it.
  const indexes = diskIndexStore((key) => dirname(catalog.bankPath(key)));
  // Only the local address: the application has no sign-in, so it is reached through a tunnel.
  const gortach = await startGortach({ catalog, indexes, port: args.port, host: "127.0.0.1" });
  console.log(
    startupMessage({
      port: gortach.port,
      ssh: args.ssh ?? `${userInfo().username}@${hostname()}`,
    }),
  );
}
