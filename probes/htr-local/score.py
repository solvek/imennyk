# Score HTR line outputs against the reference line texts of reading-1.
# CER (raw and normalized) per scan; name words: for every name mention whose word is written on the line,
# is it in the HTR output exactly (after normalization) or within one edit?
import json, sys, re, unicodedata, collections
lines_f, canon_f = sys.argv[1], sys.argv[2]
outs = sys.argv[3:]
canon = json.load(open(canon_f))
def norm(s):
    s = unicodedata.normalize("NFC", s).lower()
    for a, b in (("ѣ", "е"), ("і", "и"), ("ї", "и"), ("ѳ", "ф"), ("ѵ", "и"), ("є", "е"), ("ё", "е"), ("й", "и"), ("'", ""), ("’", "")):
        s = s.replace(a, b)
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"ъ\b", "", s)
    return " ".join(s.split())
def lev(a, b):
    if len(a) < len(b): a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]
cn = {k: {norm(s): norm(v) for s, v in d.items()} for k, d in canon.items()}
def pat_roots(w):
    return re.sub(r"(овичъ|евичъ|ович|евич|овна|евна|ова|ева|овъ|евъ|ов|ев|ивъ|ив|ина|инъ|ин)$", "", w)
L = {json.loads(l)["seg"]: json.loads(l) for l in open(lines_f)}
def find_word(line, kind, mention):
    toks = norm(line).split()
    m = norm(mention)
    best, bs = None, 0.0
    for t in toks:
        if kind == "given" and cn.get("given", {}).get(t) == m: return t
        if kind == "surname" and cn.get("surname", {}).get(t) == m: return t
        if kind == "patronymic":
            r = pat_roots(t)
            if len(r) >= 3 and (m.startswith(r[:-1]) or cn.get("given", {}).get(r) == m or cn.get("given", {}).get(r + "и") == m): return t
        s = 1 - lev(t, m) / max(len(t), len(m))
        if s > bs: best, bs = t, s
    return best if bs >= 0.6 else None
targets = []
for seg, l in L.items():
    for kind, txt in l["names"]:
        w = find_word(l["text"], kind, txt)
        if w and len(w) >= 3: targets.append((seg, kind, w))
print(f"name words written on the lines: {len(targets)} of {sum(len(l['names']) for l in L.values())} mentions; by kind", dict(collections.Counter(k for _, k, _ in targets)))
def cer(pairs):
    e = sum(lev(r, p) for r, p in pairs); n = sum(len(r) for r, _ in pairs)
    return 100 * e / max(n, 1)
for o in outs:
    P = {json.loads(l)["seg"]: json.loads(l) for l in open(o)}
    P = {s: v for s, v in P.items() if s in L}
    name = o.split("/")[-1].rsplit(".", 1)[0]
    print(f"\n== {name}: {len(P)} lines, {sum(p.get('sec',0) for p in P.values())/60:.1f} CPU-min")
    for scan in ("783", "1087", "39"):
        pr = [(L[s]["text"], P[s]["pred"]) for s in P if L[s]["scan"] == scan]
        if not pr: continue
        prn = [(norm(a), norm(b)) for a, b in pr]
        print(f"  scan {scan}: lines {len(pr)}, CER raw {cer(pr):.1f}%, CER norm {cer(prn):.1f}%")
    by = collections.defaultdict(lambda: [0, 0, 0])
    for seg, kind, w in targets:
        if seg not in P: continue
        toks = norm(P[seg]["pred"]).split()
        k = (L[seg]["scan"] if L[seg]["scan"] != "39" else "39", kind)
        by[k][0] += 1
        if w in toks: by[k][1] += 1
        elif any(lev(w, t) <= 1 for t in toks): by[k][2] += 1
    for k in sorted(by):
        n, ex, near = by[k]
        print(f"  {k[0]:>5} {k[1]:<10} n={n:<4} exact {100*ex/n:5.1f}%  ≤1 edit {100*(ex+near)/n:5.1f}%")
    cy = [v for k, v in by.items() if k[0] != "39"]
    n = sum(v[0] for v in cy); ex = sum(v[1] for v in cy); nr = sum(v[2] for v in cy)
    if n: print(f"  Cyrillic scans, all name words: n={n} exact {100*ex/n:.1f}%  ≤1 edit {100*(ex+nr)/n:.1f}%")
    sur = [v for k, v in by.items() if k[0] != "39" and k[1] == "surname"]
    n = sum(v[0] for v in sur); ex = sum(v[1] for v in sur)
    if n: print(f"  Cyrillic surnames: n={n} exact {100*ex/n:.1f}%  -> wrong {100-100*ex/n:.1f}%")
