# Sample 60 name-bearing reference lines per Cyrillic scan (seed 7) and cut them with the line polygon masked
# (background outside the polygon), so a crop holds no parts of the neighbouring lines.
# Usage: python masked.py <bank.sqlite> <raw dir> <crops dir from crops.py> <out dir>
import json, sqlite3, random, os, sys
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
bank, raw, crops, out = sys.argv[1:5]
c = sqlite3.connect(bank)
poly = {i: json.loads(p) for i, p in c.execute("select id,polygon from segment where polygon is not null")}
dims = {n: (w, h) for n, w, h in c.execute("select name,width,height from scan")}
L = [json.loads(l) for l in open(os.path.join(crops, "lines.jsonl"))]
random.seed(7)
sub = []
for scan in ("783", "1087"):
    cand = [l for l in L if l["scan"] == scan and l["names"]]
    sub += random.sample(cand, min(60, len(cand)))
os.makedirs(out, exist_ok=True)
imgs = {}
with open(os.path.join(crops, "sub.jsonl"), "w") as f, open(os.path.join(out, "sub.jsonl"), "w") as g:
    for l in sub:
        f.write(json.dumps(l, ensure_ascii=False) + "\n")
        W, H = dims[l["scan"]]
        if l["scan"] not in imgs:
            imgs[l["scan"]] = Image.open(os.path.join(raw, l["scan"] + ".jpg")).convert("RGB")
        pts = [(x * W, y * H) for x, y in poly[l["seg"]]]
        x0 = max(0, int(min(p[0] for p in pts)) - 6); y0 = max(0, int(min(p[1] for p in pts)) - 6)
        x1 = int(max(p[0] for p in pts)) + 6; y1 = int(max(p[1] for p in pts)) + 6
        crop = imgs[l["scan"]].crop((x0, y0, x1, y1))
        m = Image.new("L", crop.size, 0)
        ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in pts], fill=255)
        bg = Image.new("RGB", crop.size, (235, 225, 205)); bg.paste(crop, (0, 0), m)
        p = os.path.join(out, f"{l['seg']}.png"); bg.save(p)
        g.write(json.dumps({**l, "img": p}, ensure_ascii=False) + "\n")
print(len(sub))
