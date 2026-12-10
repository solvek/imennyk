# FamilySearch through headless Chrome on a server

Case scans are on FamilySearch behind a login, with no public API. The agent works with them through a real Chrome that runs permanently on the main host and is already signed in. This document covers how to set it up, how to get into it, how to get image numbers, links and full-size scans from FamilySearch, and the pitfalls. What to do with the scans next: [workflow.md](workflow.md).

## What is on the host
| What | How |
|---|---|
| Chrome for Testing | `/opt/chrome`, symlink `/usr/local/bin/chrome-headless` (installed with `npx @puppeteer/browsers install chrome@stable --path /opt/chrome`) |
| virtual display | `xvfb.service`, display `:99` |
| Chrome | `chrome-headless.service`: a normal (not `--headless`) Chrome on display `:99`, DevTools on `127.0.0.1:9222`, profile `/var/lib/chrome-profile` |
| access for a human | `x11vnc.service` (`127.0.0.1:5900`) and `novnc.service` (`127.0.0.1:6080`); nothing is exposed outside |

The profile is on disk: FamilySearch cookies survive restarts of Chrome and of the server. The login was done once by hand with «Remember me» ticked.

Agents (Claude Code, Cursor) connect to `http://127.0.0.1:9222` over CDP: `chromium.connectOverCDP`, puppeteer `connect`, or a raw WebSocket from `webSocketDebuggerUrl` in `http://127.0.0.1:9222/json/list` (Node 24 has a global `WebSocket`). The port listens on localhost only: from a laptop reach it with `ssh -N -L 9222:127.0.0.1:9222 <host>`.

## Details
- **Not `--headless`.** FamilySearch (bot protection) returns «Access Denied, Error 15» for a User-Agent with `HeadlessChrome`. So Chrome runs non-headless, on Xvfb, with `--user-agent="… Chrome/156.0.0.0 Safari/537.36"` (no `Headless`) and `--disable-blink-features=AutomationControlled`. Check: `curl -s 127.0.0.1:9222/json/version` must show plain `Chrome`, not `HeadlessChrome`.
- **Flags for normal mode on a server.** `--no-sandbox` (root), `--password-store=basic --no-first-run --no-default-browser-check`: without them Chrome on the display hangs at start on D-Bus/keyring and does not open the DevTools port.
- **Chrome 136+ ignores `--remote-debugging-port` with the default profile.** Hence a separate profile (`--user-data-dir=/var/lib/chrome-profile`).
- **The DevTools screencast window (`chrome://inspect`) does not pass the keyboard** to input fields: you cannot sign in that way. For a human, noVNC: `ssh -N -L 6080:127.0.0.1:6080 <host>`, then `http://localhost:6080/vnc.html` (no password). Paste text through the noVNC panel.
- **The session can drop** (inactivity, security checks). Sign: the FamilySearch tab shows the sign-in page instead of the viewer, or `view=explore` is missing. Then ask the owner to sign in again through noVNC: Chrome remembers the login and password (profile `/var/lib/chrome-profile`), the form fills itself, so one click on «Sign in» is enough. The agent signs in itself: `node <skill>/scripts/familysearch-scan/login.mjs <.env file>` takes `FAMILY_SEARCH_USER` and `FAMILY_SEARCH_PASSWORD` from the environment or from the given `.env` (default: `.env` of the current folder), types them through CDP and prints only «signed in» or an error; the password contains `#` and `$`, so the file is read as is, not through `--env-file`. The values are never printed or stored.
- **Do not pull session cookies or tokens out of the browser** into files or environment variables. Everything that needs the session is done inside the browser (see below); only scans go to disk.
- **`fetch()` from the page to `sg30p0.familysearch.org` (CORS) fails**, but `<img>` works. So scans are taken as tiles through `Image` and CDP `Network.getResponseBody`, not through `fetch`.
- Open a new tab with `PUT http://127.0.0.1:9222/json/new?<url>` and close it after work (`/json/close/<id>`) so tabs do not pile up.

## Image numbers and links
An image group (DGS, an id like `TH-7791-147528-782-7`) is the sequence of images of a case; each image is a spread of the book. The citation page link is `https://www.familysearch.org/ark:/61903/3:1:<ark>?view=explore&groupId=<group>&lang=uk`.
- **Image number**: in the viewer, «Image 48 of 68» (in the viewing window this is the «Enter Image number» field, `input[type=number]`; the DOM also has `aria-label="Image Viewer"`). This is `citation.page` (`record-sheet.md`, "Scan and link in every row", «Скан і посилання в кожному рядку»). The printed folio number on the page itself (e.g. «42» top right) is something else: it goes into the record's note, but the citation page is the image number.
- **The image ark (`3:1:3QHK-…`) is opaque.** The link cannot be computed from the group and image numbers: `dgs:<group>_000NN` is a different identifier; the ark does not follow from it.
- **How to collect the arks of all images in a group.** Open the first image of the group in the viewing window and step through the group with the right arrow key (`ArrowRight` through CDP `Input.dispatchKeyEvent`); after each step read `location.href` and the number from «Image N of M». The result is `scans.tsv` in the case workspace with columns `scan` (`n_048`), `ark`, `url`. The address updates with a small delay, so wait for the image number to change before reading.
- **Group key**: from `groupId=` in the address; it is also in the tab title («Церковні записи, Волинська духовна консисторія (ф. 35), 1918-1939: …»), along with the date range and record types of the case.

## Full-size scan
The viewer shows the image as a tile pyramid (Deep Zoom): `https://sg30p0.familysearch.org/service/records/storage/deepzoomcloud/dz/v1/apid:<id>/image_files/<level>/<column>_<line>.jpg`. `apid` is the internal image id, visible only in tile addresses in the open viewer, not in the ark. Level 9 is a thumbnail, the highest (13 in our cases) is full resolution (~6200×5000 px). A tile is 256×256 px, with a 1 px overlap between tiles (257/258 px).

Helper [`scripts/familysearch-scan/scan.mjs`](../scripts/familysearch-scan/scan.mjs) (needs ImageMagick and Chrome):
```
node <skill>/scripts/familysearch-scan/scan.mjs '<image link>' /var/tmp/<case>/n048.jpg
```
What it does:
1. Opens the link in a new tab and waits for the viewer tiles; takes `apid` from the first one.
2. In the page, tries `Image` for levels 10, 11, … (the maximum is the first that does not exist, minus one) and for the `column×row` grid at that level.
3. Loads all tiles of the highest level as `<img>` (cache off) and reads their bytes from CDP through `Network.getResponseBody` (cookies do not leave the browser).
4. Stitches the tiles with ImageMagick: `-chop 1x1` on all but the first column and first row (overlap), `+append`, `-append`.
The result is a full-size JPEG (~6 MB, ~15 seconds per image). Scans are kept in `/var/tmp/<case>/`, not in git (on the main host `/tmp` is in memory).

Then the scan is read in enlarged fragments per [workflow.md](workflow.md), "Reading". For an overview, first a reduced copy (`magick n048.jpg -resize 22% n048_s.jpg`, ~1360 px wide), then strips from the needed places.

## Trees (Family Tree)
The same signed-in Chrome also gives pedigrees: a tab on `familysearch.org` calls `fetch('/service/tree/…')` and returns JSON; cookies and tokens do not leave the browser (`/platform/…` without a token gives 401; we do not use it). Addresses, the generation walk and the rule about the living: [familysearch-tree.md](familysearch-tree.md).

## When something does not work
| Sign | Cause and what to do |
|---|---|
| `curl 127.0.0.1:9222/json/version` empty | Chrome does not listen on the port: `systemctl status chrome-headless`, `journalctl -u chrome-headless`; check that `xvfb.service` is active |
| «Access Denied, Error 15» | User-Agent contains `Headless` or Chrome runs with `--headless`: check `json/version` |
| `no tile base (not logged in or viewer failed)` in the helper | session dropped or the image did not open: open a tab with that link and look at the page |
| `tiles N/M` | not all tiles loaded in time: repeat; check the network |
| `chrome://inspect` empty | no tunnel to 9222, or `localhost:9222` not added in Configure |
