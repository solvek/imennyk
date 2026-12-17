# Scan markup («Розмітка скана»)

**Markup** — the lines of text on a scan with outlines (in fractions of the scan size, 0–1). The model finds only lines; reading builds records from lines and words from reading boxes. Markup is required for indexing (skip only when the person explicitly says so): run it on every scan before reading ([workflow.md](workflow.md), step 5). Reading with boxes alone is left only for old banks. It works without sign-in to Predok and without network.

## Commands
`node <skill>/scripts/markup.mjs <run|lines|crop> <case> …`; all have `--help` and `--json`.

| Command | What |
|---|---|
| `markup.mjs run <case> [scan…] [--model FILE] [--runtime DIR] [--no-equalize]` | find the lines of the case's scans (those whose file is in the raw scan folder) and write them to the bank as a new markup `origin = 'model'`; skips a scan already marked up by the same tool; refuses a scan whose file does not match the size or md5 in the bank. Before the model the scan's contrast is equalized so faint ink is not lost; `--no-equalize` turns this off (the tool name then ends in `noeq`) |
| `markup.mjs lines <case> <scan>` | the lines of the scan's latest model markup in reading order: segment id (reading names it in `lines[].segment`), order and frame in pixels (`x y w×h`); needs neither the model nor the runtime |
| `markup.mjs crop <case> <segment id> <file>` | cut the segment's frame from the scan into a JPEG (for close reading) |

## What is needed
- **The model** comes with the skill: `assets/blla.onnx` (its provenance — `assets/blla.onnx.md`). Another one — `--model` or `$IMENNYK_BLLA_MODEL`.
- **Two packages** — `onnxruntime-node` and `sharp` — are not part of the skill (native code of one platform). For `run` and `crop` they are installed into the runtime folder with one command; when they are missing, `markup.mjs` itself prints what to run:
  ```bash
  npm install --prefix ~/.cache/imennyk/runtime onnxruntime-node@1.31.1 sharp@0.35.6
  ```
  npm 11 may warn that the `postinstall` of `onnxruntime-node` is blocked: markup works without it, the warning can be ignored.
  The runtime folder — `--runtime`, then `$IMENNYK_RUNTIME`, then `$XDG_CACHE_HOME/imennyk/runtime`. `lines` and `--help` do not need the packages.
- The scan must be in the case's raw scan folder ([workspace.md](workspace.md)) as `<scan name>.jpg` (`.jpeg`, `.png`, `.webp`).

## Next
Reading based on markup (record → lines → words) — [workflow.md](workflow.md#reading-with-markup-читання-з-розміткою); what to attach to what in each document type — [document-types/](document-types/README.md). Model markup does not change: a new reading writes its own `reading` markup, and a repeated `run` with another tool (other weights, a new implementation version, `--no-equalize`) adds one more. Markup of version `imennyk-blla 1.0` was made without equalization: on faint scans it misses lines, so such scans should be marked up again before reading.
