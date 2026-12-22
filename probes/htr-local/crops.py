# Cut reference lines (reading layout, with text) out of the scans: crops/<scan>/<segid>.png + lines.jsonl
import sqlite3, json, sys, os
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
bank, raw, out = sys.argv[1:4]
c = sqlite3.connect(bank)
scans = {i: (n, w, h) for i, n, w, h in c.execute("select id,name,width,height from scan")}
rows = c.execute("""select s.id, l.scan_id, s.parent_id, s.ord, s.x0, s.y0, s.x1, s.y1, s.text
  from segment s join layout l on l.id=s.layout_id
  where s.kind='line' and s.text is not null and s.polygon is not null and l.origin='reading' order by l.scan_id, s.id""").fetchall()
names = {}
for seg, kind, text in c.execute("select segment_id, kind, text from name_mention"):
    names.setdefault(seg, []).append([kind, text])
imgs = {}
with open(os.path.join(out, "lines.jsonl"), "w") as f:
    for sid, scan, rec, ord_, x0, y0, x1, y1, text in rows:
        name, W, H = scans[scan]
        if name not in imgs:
            imgs[name] = Image.open(os.path.join(raw, name + ".jpg")).convert("RGB")
        im = imgs[name]
        pad = 6
        box = (max(0, int(x0 * W) - pad), max(0, int(y0 * H) - pad), min(W, int(x1 * W) + pad), min(H, int(y1 * H) + pad))
        os.makedirs(os.path.join(out, name), exist_ok=True)
        p = os.path.join(out, name, f"{sid}.png")
        im.crop(box).save(p)
        f.write(json.dumps({"seg": sid, "scan": name, "record": rec, "ord": ord_, "text": text, "names": names.get(sid, []), "img": p, "w": box[2]-box[0], "h": box[3]-box[1]}, ensure_ascii=False) + "\n")
print(len(rows))
