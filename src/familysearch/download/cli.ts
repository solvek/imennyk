// Thin command line over the FamilySearch download: wires the process to runDownload (command.ts).
//   download <group> --out DIR
import { setTimeout as sleep } from "node:timers/promises";
import { openImageGroup } from "./browser.ts";
import { runDownload } from "./command.ts";
import { localFolder, paceFile } from "./folder.ts";

process.exitCode = await runDownload(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date(),
  clock: { now: () => Date.now(), sleep: async (ms) => sleep(ms), random: () => Math.random() },
  openGroup: openImageGroup,
  openFolder: localFolder,
  openPace: paceFile,
});
