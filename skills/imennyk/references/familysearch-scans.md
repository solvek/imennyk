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
- **Do not pull session cookies or tokens out of the browser** into files or environment variables. Everything that needs the session is done inside the browser (see below); only scans go to disk. The one exception is the header `familysearch-download.mjs` holds in memory while it runs.
- **`fetch()` from the page to `sg30p0.familysearch.org` (CORS) fails**, but `<img>` works. So scans are taken as tiles through `Image` and CDP `Network.getResponseBody`, not through `fetch`.
- Open a new tab with `PUT http://127.0.0.1:9222/json/new?<url>` and close it after work (`/json/close/<id>`) so tabs do not pile up.

## Image numbers and links
An image group (DGS, an id like `TH-7791-147528-782-7`) is the sequence of images of a case; each image is a spread of the book. The citation page link is `https://www.familysearch.org/ark:/61903/3:1:<ark>?view=explore&groupId=<group>&lang=uk`.
- **Image number**: in the viewer, «Image 48 of 68» (in the viewing window this is the «Enter Image number» field, `input[type=number]`; the DOM also has `aria-label="Image Viewer"`). This is `citation.page` (`record-sheet.md`, "Scan and link in every row", «Скан і посилання в кожному рядку»). The printed folio number on the page itself (e.g. «42» top right) is something else: it goes into the record's note, but the citation page is the image number.
- **The image ark (`3:1:3QHK-…`) is opaque.** The link cannot be computed from the group and image numbers: `dgs:<group>_000NN` is a different identifier; the ark does not follow from it.
- **How to collect the arks of all images in a group.** Open the first image of the group in the viewing window and step through the group with the right arrow key (`ArrowRight` through CDP `Input.dispatchKeyEvent`); after each step read `location.href` and the number from «Image N of M». The result is `scans.tsv` in the case workspace with columns `scan` (`n_048`), `ark`, `url`. The address updates with a small delay, so wait for the image number to change before reading.
- **Group key**: from `groupId=` in the address; it is also in the tab title («Церковні записи, Волинська духовна консисторія (ф. 35), 1918-1939: …»), along with the date range and record types of the case.

## Downloading a whole image group: `familysearch-download.mjs` (the current way)
To get the scans of a case onto disk, use this command: it saves every frame of the group as the full-size JPEG the image server gives (`dist.jpg`), one request per frame, no stitching and no ImageMagick. The tile helpers in "Full-size scan" below are the older route.

```
node <skill>/scripts/familysearch-download.mjs download <DGS or …/search/film/<DGS> link> --out /var/tmp/<case>
```

- **Needs** the signed-in Chrome on `127.0.0.1:9222` (above). Keep a viewer tab with any image open there: the command reloads it to read the header below. Without one it opens the group itself.
- **How it works.** The list of frames is asked inside the browser: `https://www.familysearch.org/service/records/storage/dascloud/das/v2/dgs:<DGS>`, then its `children` link, sorted by `order`. Each frame is `https://sg30p0.familysearch.org/service/records/storage/deepzoomcloud/dz/v1/apid:<apid>/dist.jpg`, fetched by the command itself (a `fetch` from the page fails on CORS) with the `Authorization` header the viewer sends to that server. The header is read from the viewer's requests over DevTools and stays in the memory of the process: do not print it, save it or put it anywhere else. This is the one exception to "do not pull tokens out of the browser".
- **Pace.** By default 3–5 seconds between frames and a rest of 35 minutes after every 800 frames: the site seems to count the frames of an account over hours (429 came after about 900–990). On HTTP 429 it waits 30, 45, 60, then 90 minutes (plus up to 5) and goes on with doubled pauses for 24 hours; after 6 in a row it stops. Do not shorten the pauses or the rest without the person's word. Run one download at a time per account.
- **One `--pace-file FILE` for all downloads of an account** on the host: it keeps the count of frames, a rest not over yet and the slower pace between runs. Without it every group counts from zero, and several small groups in a row run into a 429.
- **Stops at once** on a captcha or HTTP 403 (`DOWNLOAD_CAPTCHA`), a missing frame or a strange answer. Do not retry in a loop: tell the person. After a stop on `DOWNLOAD_RATE_LIMITED`, run the same command again: with `--pace-file` it waits by itself, without it add `--initial-wait-min 30`.
- **Continuing.** Frames already in the folder are skipped, so the same command finishes an interrupted download. `--from N --to N` takes a part (positions in the group). Files are named by the frame name of the group. `--help` lists the other options (pause, rest, `--json`).
- The command does not record image links: collect them as in "Image numbers and links".

## Full-size scan by tiles (older route)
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

## The person's own Chrome (Claude in Chrome): no download, tiles in an overlay
When the agent drives the person's own Chrome through the Claude in Chrome tools instead of the host Chrome on `127.0.0.1:9222`, the routes above do not work:
- **The viewer's download button is disabled** for many image groups (DAZhO 1/74/407 among them): its tooltip says «Ця функція відключена через обмеження, вказані в договорі» (the function is off by the terms of the contract). Do not look for another way to save the file; there is none in that browser.
- **The tools have no CDP and no file upload.** They cannot open `file://` addresses, cannot attach a local file to a page (only a screenshot, with `upload_image`), and `fetch` of the tiles is refused by CORS. So no full-size scan reaches the disk.

What works (tested 2026-12-12): in the signed-in viewer tab, `javascript_tool` builds a full-window overlay of `<img>` tiles of the highest level for one region of the scan, with a red ruler of full-scan pixels on the left; a `computer` screenshot of the tab is then a strip like `scan-crops/crops.mjs` makes, and `upload_image` gives it to a chat (for example the web Gemini: [web-gemini.md](web-gemini.md)). The `apid` argument can be the image's ark in the form `3:1:<ark>` (the tile address becomes `…/dz/v1/apid:3:1:<ark>/image_files/…`; confirmed on all 36 scans of parish r50 of DAZhO 1/74/407), so the ark from the image link is enough; the internal `apid` from a tile address of the open viewer works too. Scan pixels are those of the highest level, so `y` read from the ruler matches the markup of a bank made from a downloaded scan; check the width and height against the bank's `scan` row.

```js
// strip(apid, x0, x1, y0, y1[, level]) — region in full-scan pixels; level 13 for scans 4097–8192 px wide
window.strip = function (apid, x0, x1, y0, y1, level = 13) {
  const T = 256, f = 2 ** (13 - level), R = 60, vw = innerWidth, vh = innerHeight;
  document.getElementById('ov')?.remove();
  window.__ld = 0; window.__n = 0; // tiles loaded / total: check before the screenshot
  const o = document.createElement('div'); o.id = 'ov';
  o.style.cssText = `position:fixed;inset:0;background:#fff;z-index:2147483647;overflow:hidden`;
  const s = Math.min((vw - R) / (x1 - x0), vh / (y1 - y0));
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:${R}px;top:0;width:${(x1 - x0) * s}px;height:${(y1 - y0) * s}px;overflow:hidden`;
  o.appendChild(box);
  const base = `https://sg30p0.familysearch.org/service/records/storage/deepzoomcloud/dz/v1/apid:${apid}/image_files/${level}/`;
  for (let c = Math.floor(x0 / T / f); c <= Math.floor((x1 - 1) / T / f); c++)
    for (let r = Math.floor(y0 / T / f); r <= Math.floor((y1 - 1) / T / f); r++) {
      const im = document.createElement('img'); window.__n++; im.onload = () => window.__ld++; im.src = `${base}${c}_${r}.jpg`;
      const lx = (c * T - (c > 0 ? 1 : 0)) * f, ty = (r * T - (r > 0 ? 1 : 0)) * f; // 1 px tile overlap
      im.style.cssText = `position:absolute;left:${(lx - x0) * s}px;top:${(ty - y0) * s}px;transform-origin:0 0;transform:scale(${s * f});max-width:none`;
      box.appendChild(im);
    }
  for (let y = Math.ceil(y0 / 50) * 50; y < y1; y += 50) { // ruler: ticks every 50, labels every 100
    const t = document.createElement('div'), big = y % 100 === 0;
    t.style.cssText = `position:absolute;left:${big ? R - 22 : R - 12}px;top:${(y - y0) * s}px;width:${big ? 22 : 12}px;height:2px;background:red`;
    o.appendChild(t);
    if (big) { const l = document.createElement('div'); l.textContent = y; l.style.cssText = `position:absolute;left:0;top:${(y - y0) * s - 8}px;font:bold 13px sans-serif;color:red`; o.appendChild(l); }
  }
  document.body.appendChild(o);
  return { s };
};
```

- The strip geometry of `crops.mjs`: page L `x` 0.115–0.52 of the width, page R 0.53–0.935; `y` from 0.10 to 0.96 of the height in strips of 1500 px every 1350 px (four per page). Wait until the tiles have loaded (after 5 s a full-scale strip still had white blocks: look before the screenshot), then take the screenshot.
- The screenshot has the size of the window (about 1500–1900 px wide): a strip is shown at roughly 0.5–0.6 of full resolution, which is enough for a confession register. A whole spread for an overview: `strip(apid, 0, width, 0, height, 12)`.
- A screenshot id expires in minutes: upload it right after taking it. Remove the overlay (`document.getElementById('ov').remove()`) before using the viewer again; navigating away drops the function, define it again.
- No case files are written: the bank keeps the image link as its scan address, as with a download. Markup (`markup.mjs`) still needs a full-size file, so a case read this way without a download is read without new markup, or with markup already in the bank.
- **A case with no scans in the bank yet** (confirmed on parish r47 of DAZhO 1/74/407, 34 images): collect the scans in the same tab. Step the viewer with `ArrowRight` (wait about 3 s), then read `location.pathname` (the ark) and the image-number input; `3:1:<ark>` serves as the `apid` of `strip()`, so no internal apid needs collecting. A stale read shows up as a repeated ark (1 in 34 on r47): check that they are unique. Size: tile `8/0_0` gives it roughly; then load the last tile of the highest level, `W = c × 256 − 1 + naturalWidth` (H likewise). This deep-zoom size is about 26 px smaller than the raw file. `indexing.mjs scans` takes rows of `{name, url, width, height}` without a file or md5, and `run-start` and `compact` work without markup.

## Trees (Family Tree)
The same signed-in Chrome also gives pedigrees: a tab on `familysearch.org` calls `fetch('/service/tree/…')` and returns JSON; cookies and tokens do not leave the browser (`/platform/…` without a token gives 401; we do not use it). Addresses, the generation walk and the rule about the living: [familysearch-tree.md](familysearch-tree.md).

## When something does not work
| Sign | Cause and what to do |
|---|---|
| `curl 127.0.0.1:9222/json/version` empty | Chrome does not listen on the port: `systemctl status chrome-headless`, `journalctl -u chrome-headless`; check that `xvfb.service` is active |
| «Access Denied, Error 15» | User-Agent contains `Headless` or Chrome runs with `--headless`: check `json/version` |
| `POST ident.familysearch.org/login` returns `200`, then browser lands on `https://ident.familysearch.org/` with `503 Service Unavailable` | The login succeeded and returned JSON `{"redirectUrl":"https://ident.familysearch.org/oauth2/authorize?..."}`, but the frontend dropped the path. Capture `redirectUrl` from the `/login` XHR response and navigate directly to it to complete sign-in (`www.familysearch.org/en/home/portal/`). |
| `fetch` to `www.familysearch.org/dz/v1/…/dist.jpg` returns `403` `text/html` (Imperva/Incapsula script) even when signed in and `list()` works | Bot protection blocks the cookie-based `www.familysearch.org/dz/v1` endpoint. Use `familysearch-download.mjs` (`sg30p0.familysearch.org/.../dist.jpg` with the viewer's `Authorization` header). Classify `403` or `text/html` as `DOWNLOAD_CAPTCHA` (stop, do not retry in a loop) — only `401` is `DOWNLOAD_AUTH_REQUIRED`. |
| «This account has been suspended» on `ident.familysearch.org` | Account is blocked by FamilySearch: stop and ask the owner for another account |
| `no tile base (not logged in or viewer failed)` in the helper | session dropped or the image did not open: open a tab with that link and look at the page |
| `tiles N/M` | not all tiles loaded in time: repeat; check the network |
| `chrome://inspect` empty | no tunnel to 9222, or `localhost:9222` not added in Configure |
