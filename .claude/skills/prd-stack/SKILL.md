---
name: prd-stack
description: Brings up the indexing stack (Chrome, Antigravity, Imennyk, sign-ins) and indexes, or goes on indexing, a set of archival cases with scan markup; reads with Antigravity or Gemini in the browser, keeps banks in a temporary folder and uploads them to Google Drive. Use for «prd-stack», «підготуй стек», «проіндексуй набір справ», «продовжуй індексацію».
argument-hint: <опис набору справ>
---

# prd-stack

**Argument:** a free-text description of a set of cases, e.g. «ДАВО Р-3247-2, Любомльський район, 1945» or «ДАЖО 118/14, справи 301–311». No argument: list the unfinished sets in the stack folder and on Drive, and ask which one to take.

Speak to the person in their language; prompts and notes for models are English. Do not stop between cases; stop only for what needs the person (a sign-in, a CAPTCHA, a spent quota, an ambiguous set of cases).

## Where things are
- Imennyk: this repository (`git pull` first). Its skill `skills/imennyk/SKILL.md` defines reading, markup and the bank: follow it, this file does not repeat it. `$IMENNYK` below is `skills/imennyk/scripts`.
- Scripts for downloads, queues and Chrome: the private repository `predok-index`, next to this one. Read its `AGENTS.md` and `docs/scan-downloads.md` before downloading. `$INDEX` below is its checkout.
- Stack folder: `$STACK/<slug of the set>/`, an Imennyk workspace. `$STACK` defaults to `/mnt/data/Temp/stack` on `pserver` (its `/tmp` is RAM), elsewhere `/var/tmp/stack`. Banks and scans never go into git.

## 1. Prepare the stack
Check each item and fix only what is missing.

1. **Chrome** with the debug port on `127.0.0.1:9222`: `$INDEX/scripts/ensure-chrome.sh` (`pserver`). Never stop a running Chrome. The person sees it through noVNC (address in `docs/scan-downloads.md`).
2. **FamilySearch.** The login and password are `FAMILY_SEARCH_USER` and `FAMILY_SEARCH_PASSWORD` in `$INDEX/.env`. Only that account: never the owner's personal one. `node $INDEX/scripts/fs-login.mjs` signs in; on «already signed in», check in the tab that it is the same account, otherwise sign out and run it again. Never print, commit or send the values. A missing variable: ask the person to add it to `.env`, not to paste it into the chat.
3. **Antigravity:** `command -v agy` (install: `curl -fsSL https://antigravity.google/cli/install.sh | bash`), then `agy usage`. Not signed in: run `agy` in a wide `tmux`, choose Google sign-in, give the person the link and enter the code they send back.
4. **Gemini in the browser:** open `https://gemini.google.com/app` in that Chrome. Signed out: ask the person to sign in there; never type a Google password.
5. **Imennyk:** Node 24+; `node $IMENNYK/markup.mjs run --help`; install the runtime packages it names (`skills/imennyk/references/markup.md`).
6. **Drive:** `~/.local/bin/rclone lsf gdrive-predok: --drive-root-folder-id <banks folder id>` (see «Banks on Drive»). No remote or a 401: ask the person to re-authorize it; reading may go on meanwhile, say that nothing is uploaded yet.

End with one short report: what is ready and what waits for the person.

## 2. Start or resume
1. Turn the description into a list of cases (call number, FamilySearch image group, document type, years) from the tables `predok-index` points to (`ragz-3247-2/cases.csv`; the sheet «ДАВО описи» through `scripts/scan-cases.mjs`). Ambiguous: ask.
2. No workspace yet: `node $IMENNYK/workspace.mjs init "$STACK/<slug>" --credit "<contributor.credit of $INDEX/imennyk.yaml, or ask>"`.
3. Restore what is already on Drive: `node .claude/skills/prd-stack/banks.ts pull "$STACK/<slug>"`.
4. Skip what is done: `stack.md` of the set, banks and `notes.txt` in `$INDEX/cases/` and `$INDEX/ragz-3247-2/`. Processed cases are not redone.
5. Keep `$STACK/<slug>/stack.md`: a line per case — state (`to download`, `markup`, `reading`, `done`, `blocked: why`), scans read of total, next step. Update it after every step; a new session resumes from it alone.

## 3. Per case
1. **Scans.** Already on Drive (`predok-scans/…`): copy them from there, do not download twice. Otherwise through the download queue (`scripts/scan-queue.sh`, `scripts/scan-download.mjs`, `scripts/scan-upload.sh`), one case at a time on the host. Put them in the workspace raw folder of the case (`workspace.mjs case <key> --create`).
2. **Bank:** `indexing.mjs init`, then `scans` with the link of every scan.
3. **Markup — required, before any reading:** `$INDEX/scripts/markup-run.sh <case folder>` (it waits in the markup queue and runs `markup.mjs run`; `IMENNYK_MARKUP` points it at another checkout). A scan without model markup is not read.
4. **Reading — only Antigravity (`agy`) or Gemini in the browser.** Claude drives, checks and assembles; it does not read the documents itself. Record the model in `indexing.mjs run-start --model …`.
   - `agy`: `agy -p "<prompt: spec, strips, context>" --model gemini-4-neon --effort low --add-dir <dir>`, from an empty folder (otherwise project files are sent with every call).
   - Gemini web: over the debug port, as `$INDEX/scripts/gemini-read.mjs` does (that script writes RAGZ act notes; for other types reuse its upload and wait steps). Choose 4 Neon, thinking Low; about 10 requests per chat, then a new one. Procedure and limits: `skills/imennyk/references/web-gemini.md`.
   - Switch to the other reader when a quota is spent; both spent: note the reset time and go on with downloads and markup.
5. **Tie the reading to the markup** (`skills/imennyk/references/workflow.md`, «Reading with markup»): take `markup.mjs lines`, give each record and person its line ids, write with `indexing.mjs ingest` or `compact`. Do not use `scripts/notes-to-bank.py`: it makes a bank without markup.
6. **Check** by the rules of the document type, `indexing.mjs run-report`; keep doubts as doubts.
7. Upload the bank, update `stack.md`, report the case in one or two lines. Delete local scans only after they are verified on Drive and no longer needed.

## Banks on Drive
Folder «banks»: <https://drive.google.com/drive/folders/1tIQqzL5WpGSMo5hn2zuPu98qwp5QUExm> (private; another one: `PREDOK_BANKS_FOLDER`). Layout: `<slug>/<case key>/bank.sqlite` and `<slug>/stack.md`.

```bash
node .claude/skills/prd-stack/banks.ts push "$STACK/<slug>"   # snapshot, copy, verify
node .claude/skills/prd-stack/banks.ts pull "$STACK/<slug>"   # fetch banks missing locally
```

Push after every case, after every reading run, at least every 30 minutes of reading, and before stopping. A push never replaces a newer file on Drive: if it reports a difference, find out which bank is newer before doing anything.

## Not part of this skill
Loading banks into ddb, ship load and publishing: follow `predok-index` when the person asked for it.
