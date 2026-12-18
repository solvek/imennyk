# Page-level variant. Usage: BANK=<reading-1>/bank.sqlite python pagescore.py lines.jsonl canon.json <transcript>:<scan>:<L|R> ...
# Name-word recall of a page-level transcript: name words written on lines of that half page, found in the text?
import json, sys, re
sys.argv_ = sys.argv
exec(open(__import__('os').path.join(__import__('os').path.dirname(__file__), 'score.py')).read().split("def cer(")[0].replace("outs = sys.argv[3:]", "outs=[]").replace("print(f\"name words", "0 and print(f\"name words"))
import sqlite3
c = sqlite3.connect(__import__('os').environ['BANK'])
cx = {i: (x0 + x1) / 2 for i, x0, x1 in c.execute("select id,x0,x1 from segment where x0 is not null")}
for spec in sys.argv[3:]:
    path, scan, side = spec.split(":")
    txt = re.sub(r"<[^>]+>", " ", open(path).read())
    toks = norm(txt).split()
    T = [(s, k, w) for s, k, w in targets if L[s]["scan"] == scan and ((cx[s] < 0.5) == (side == "L"))]
    ex = sum(w in toks for _, _, w in T); near = sum(w not in toks and any(lev(w, t) <= 1 for t in toks) for _, _, w in T)
    sur = [(s, k, w) for s, k, w in T if k == "surname"]; sx = sum(w in toks for *_, w in sur)
    print(f"{path}: name words {len(T)}, found exact {100*ex/max(len(T),1):.1f}%, ≤1 edit {100*(ex+near)/max(len(T),1):.1f}%; surnames {len(sur)}, exact {100*sx/max(len(sur),1):.1f}%; output tokens ≈{len(toks)}")
