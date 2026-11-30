"""Time Kraken's blla in-process: network forward vs post-processing, per page.

    <venv>/bin/python -I time_kraken.py <page.jpg>...
Prints JSON lines: page, network seconds, line vectorization+polygons seconds, regions, total, lines.
"""
import json
import sys
import time
import warnings
from importlib import resources

import torch
from PIL import Image
from kraken import blla
from kraken.lib import vgsl
from kraken.lib.segmentation import polygonal_reading_order

warnings.filterwarnings("ignore")
torch.set_num_threads(torch.get_num_threads())

t = time.perf_counter()
model = vgsl.TorchVGSLModel.load_model(str(resources.files("kraken").joinpath("blla.mlmodel")))
load_s = time.perf_counter() - t
print(json.dumps({"model_load_s": round(load_s, 2), "threads": torch.get_num_threads()}))

for path in sys.argv[1:]:
    im = Image.open(path)
    t0 = time.perf_counter()
    rec = blla.compute_segmentation_map(im, model=model)
    t1 = time.perf_counter()
    regions = blla.vec_regions(**rec)
    t2 = time.perf_counter()
    regs = [r.boundary for v in regions.values() for r in v]
    lines = blla.vec_lines(**rec, regions=regs, text_direction="horizontal-lr")
    t3 = time.perf_counter()
    print(json.dumps({
        "page": path,
        "network_s": round(t1 - t0, 2),
        "regions_s": round(t2 - t1, 2),
        "lines_s": round(t3 - t2, 2),
        "lines": len(lines),
    }))
