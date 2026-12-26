// Uploads the banks of a stack folder to Google Drive, or fetches the missing ones.
// usage: node banks.ts <push|pull> <stack folder of one set>
// env: PREDOK_BANKS_FOLDER (Drive folder id), RCLONE (binary), RCLONE_REMOTE (default gdrive-predok)
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [command, folder] = process.argv.slice(2);
if ((command !== 'push' && command !== 'pull') || !folder) {
  console.error('usage: node banks.ts <push|pull> <stack folder of one set>');
  process.exit(2);
}
const set = resolve(folder);
const local = `${homedir()}/.local/bin/rclone`;
const rclone = process.env.RCLONE ?? (existsSync(local) ? local : 'rclone');
const remote = `${process.env.RCLONE_REMOTE ?? 'gdrive-predok'}:${basename(set)}`;
const root = ['--drive-root-folder-id', process.env.PREDOK_BANKS_FOLDER ?? '1tIQqzL5WpGSMo5hn2zuPu98qwp5QUExm'];
const run = (...args: string[]) => execFileSync(rclone, [...args, ...root], { stdio: 'inherit' });

if (command === 'pull') {
  // mkdir first: a set that is not on Drive yet is empty, not an error.
  run('mkdir', remote);
  const fetched = join(set, '.pull');
  rmSync(fetched, { recursive: true, force: true });
  run('copy', remote, fetched, '--filter', '+ /stack.md', '--filter', '+ /*/bank.sqlite', '--filter', '- **');
  let banks = 0;
  // A local file is never overwritten.
  const take = (from: string, to: string): boolean => {
    if (!existsSync(from) || existsSync(to)) return false;
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    const { atime, mtime } = statSync(from);
    utimesSync(to, atime, mtime);
    return true;
  };
  for (const key of existsSync(fetched) ? readdirSync(fetched) : []) {
    if (take(join(fetched, key, 'bank.sqlite'), join(set, 'cases', key, 'bank.sqlite'))) banks++;
  }
  take(join(fetched, 'stack.md'), join(set, 'stack.md'));
  rmSync(fetched, { recursive: true, force: true });
  console.log(`pulled: ${String(banks)} bank(s) of ${basename(set)}`);
} else {
  const stage = join(set, '.push');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  const cases = join(set, 'cases');
  let banks = 0;
  for (const key of existsSync(cases) ? readdirSync(cases) : []) {
    const bank = join(cases, key, 'bank.sqlite');
    if (!existsSync(bank)) continue;
    mkdirSync(join(stage, key));
    const copy = join(stage, key, 'bank.sqlite');
    // A consistent snapshot even while a run is writing.
    const db = new DatabaseSync(bank);
    db.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
    db.close();
    // The snapshot keeps the age of the bank, so that --update can tell which side is newer.
    const times = [bank, `${bank}-wal`].filter((f) => existsSync(f)).map((f) => statSync(f).mtime);
    const newest = new Date(Math.max(...times.map(Number)));
    utimesSync(copy, newest, newest);
    banks++;
  }
  const notes = join(set, 'stack.md');
  if (existsSync(notes)) {
    copyFileSync(notes, join(stage, 'stack.md'));
    utimesSync(join(stage, 'stack.md'), statSync(notes).atime, statSync(notes).mtime);
  }
  run('copy', stage, remote, '--update');
  run('check', stage, remote, '--one-way');
  rmSync(stage, { recursive: true });
  console.log(`pushed and verified: ${String(banks)} bank(s) of ${basename(set)}`);
}
