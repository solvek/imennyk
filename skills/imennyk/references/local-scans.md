# Scans in the person's folder
By default the agent downloads the case scans itself ([familysearch-scans.md](familysearch-scans.md)). Another, optional way: the person already has the scans in their own folder (downloaded them, got them from an archive); then the agent downloads nothing and indexes straight from that folder. Files are not copied; the tools write nothing into the person's folder and delete nothing from it.

## 1. The folder and scan names
Ask the person where the folder with this case's scans is, and look at the file names (and the folders above them). A scan's name in the bank is the image number («603»); it becomes the citation page ([workflow.md](workflow.md#input)); you must be able to read it from the file name.

In the case folder (next to `bank.sqlite`) write `scans.yaml`:
```yaml
# The scans of this case are in the person's folder.
folder: ~/Скани/004567890   # absolute, from ~/ or relative to the case folder
name: '_(\d+)$'             # optional: a pattern on the file name without extension
```
- `name` is a regular expression: its group 1 (with no group, the whole match) becomes the scan name; an integer loses leading zeros. For FamilySearch, where files are named `<IGN>/<IGN>_<scan number>.jpg` (`004567890/004567890_00603.jpg`), use `'_(\d+)$'`: the file becomes scan `603`. Without `name` the scan name is the whole file name without extension.
- Write the pattern in single quotes: in double quotes YAML does not accept `\d`.
- Files that do not match the pattern (cover, notes) are invisible to the tools. Two files with the same scan name are an error naming both: ask the person which one is real.
- Extensions are taken in lower case, `.jpeg` as `.jpg`. Gortach shows only `.jpg`.

Check: `node <skill>/scripts/workspace.mjs case <key>` shows the person's folder (`scans:`), `workspace.mjs show` the number of raw files of the case; or open the case in Gortach.

## 2. Online link of each scan
A scan's link is the citation page: following it, a person must see the same scan online, and `pack` requires a public address for every scan with a reading ([submit.md](submit.md)). A local path is not a link. Work out the links yourself from file and folder names, check them, and only then write them into the bank.

- **FamilySearch.** `<IGN>` in the folder and file name is the image group number (DGS); the number at the end is the image number in the group. Candidate: `https://www.familysearch.org/search/film/<IGN>?i=<number − 1>` (`i` counts from zero). This rule is a hypothesis that the control check below tests.
- **Wikimedia Commons PDFs.** For a multi-page PDF (`https://commons.wikimedia.org/wiki/File:<name>.pdf`), each scan has its own page URL: `https://commons.wikimedia.org/w/index.php?title=File:<name>.pdf&page=<N>` (1-based page number).
- **Other sources** (archive website, Google Drive etc.): look in folder and file names for a call number, case number, file id; if the person gave links to a few scans, derive the rule from them.
- **Unclear: ask the person** where the scans come from and how to open one scan online. Do not invent links. No online copy: tell the person that the bank can then be indexed and reviewed, but `pack` will not accept it.

**Control check.** Open the candidates in the signed-in Chrome ([familysearch-scans.md](familysearch-scans.md)) for the first, the last and a few scans in the middle: the viewer must show the same image («Image N of M» with the right N of the same group, the same page as the local file). Write into the bank the address where the viewer stopped (for FamilySearch, the image ark with `view=explore`), as when downloading; if the viewer did not open the image or showed another one, the rule is wrong: look for another or ask the person.

## 3. Scans in the bank
`scans.json` holds only names and links; the command takes width, height and MD5 from the files in the person's folder:
```json
[{ "name": "603", "url": "https://www.familysearch.org/ark:/61903/3:1:…?view=explore&groupId=…" }]
```
`node <skill>/scripts/indexing.mjs scans <case> scans.json`. A scan without a file is refused with its name, and then no scan of the list is added.

Then everything as usual ([workflow.md](workflow.md)): markup, reading, Gortach take the files from the person's folder. Gortach has no «Витерти скани» (wipe scans) button for such a case.
