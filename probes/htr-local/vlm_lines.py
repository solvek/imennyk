import base64, json, sys, time, urllib.request, re
lines, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
P = ("Detect every text region in this Ukrainian handwritten document and return a JSON array of regions. Each region has bbox (x1 y1 x2 y2 in "
     "0..1000 normalized image coordinates), type (handwritten | printed | formula | table | annotation | image | graph), and text (transcription; "
     "empty for image/graph; LaTeX for formula; pipe-separated for table).")
L = [json.loads(l) for l in open(lines)][::max(1, 120 // n)][:n]
with open(out, "w") as f:
    for l in L:
        b = base64.b64encode(open(l["img"], "rb").read()).decode()
        req = {"messages": [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "data:image/png;base64," + b}}, {"type": "text", "text": P}]}],
               "temperature": 0, "max_tokens": 200, "chat_template_kwargs": {"enable_thinking": False}}
        t = time.time()
        r = json.load(urllib.request.urlopen(urllib.request.Request("http://localhost:8089/v1/chat/completions", json.dumps(req).encode(), {"Content-Type": "application/json"}), timeout=600))
        c = r["choices"][0]["message"]["content"]
        texts = re.findall(r'"text":\s*"((?:[^"\\]|\\.)*)"', c)
        pred = " ".join(json.loads('"' + x + '"') for x in texts) if texts else c
        f.write(json.dumps({"seg": l["seg"], "pred": pred, "sec": round(time.time() - t, 2)}, ensure_ascii=False) + "\n"); f.flush()
        print(l["text"], "||", pred, round(time.time() - t, 1), flush=True)
