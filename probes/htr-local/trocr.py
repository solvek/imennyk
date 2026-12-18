# Run a TrOCR model over crops/lines.jsonl -> out/<model>.jsonl (seg, pred, seconds)
import json, sys, time, os, torch
from PIL import Image
from transformers import TrOCRProcessor, VisionEncoderDecoderModel
mdir, lines, out = sys.argv[1:4]
beams = int(sys.argv[4]) if len(sys.argv) > 4 else 4
torch.set_num_threads(int(os.environ.get("THREADS", "4")))
pdir = os.path.join(mdir, "processor") if os.path.isdir(os.path.join(mdir, "processor")) else mdir
proc = TrOCRProcessor.from_pretrained(pdir)
model = VisionEncoderDecoderModel.from_pretrained(mdir).eval()
L = [json.loads(l) for l in open(lines)]
done = set()
if os.path.exists(out):
    done = {json.loads(l)["seg"] for l in open(out)}
B = 8
with open(out, "a") as f, torch.inference_mode():
    todo = [l for l in L if l["seg"] not in done]
    for i in range(0, len(todo), B):
        batch = todo[i:i + B]
        t = time.time()
        px = proc([Image.open(l["img"]).convert("RGB") for l in batch], return_tensors="pt").pixel_values
        ids = model.generate(px, num_beams=beams, no_repeat_ngram_size=0, max_length=128, use_cache=True, early_stopping=True)
        txt = proc.batch_decode(ids, skip_special_tokens=True)
        dt = (time.time() - t) / len(batch)
        for l, p in zip(batch, txt):
            f.write(json.dumps({"seg": l["seg"], "pred": p.strip(), "sec": round(dt, 3)}, ensure_ascii=False) + "\n")
        f.flush()
        print(i + len(batch), "/", len(todo), round(dt, 2), "s/line", flush=True)
