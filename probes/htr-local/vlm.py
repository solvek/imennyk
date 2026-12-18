import base64, json, sys, time, urllib.request
img, prompt, out = sys.argv[1:4]
b = base64.b64encode(open(img, "rb").read()).decode()
req = {"messages": [{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b}}, {"type": "text", "text": prompt}]}],
       "temperature": 0, "max_tokens": 4000, "chat_template_kwargs": {"enable_thinking": False}}
t = time.time()
r = json.load(urllib.request.urlopen(urllib.request.Request("http://localhost:8089/v1/chat/completions", json.dumps(req).encode(), {"Content-Type": "application/json"}), timeout=3600))
open(out, "w").write(r["choices"][0]["message"]["content"])
print(round(time.time() - t), "s", r.get("usage"), r.get("timings", {}).get("predicted_per_second"))
