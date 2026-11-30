"""Export Kraken's default baseline segmentation model (blla) to ONNX.

Run with the Python of a kraken environment kept outside the repository:
    <venv>/bin/python -I export_blla_onnx.py <out.onnx>
Output: the network without the final sigmoid/upsampling, input float32 [1,3,H,W]
(RGB, 0-1, inverted: 1 - x), output [1,4,H/4,W/4] logits; channels: 0 start separator,
1 end separator, 2 baseline, 3 text region.
"""
import json
import sys
from importlib import resources

import torch
from kraken.lib import vgsl


class Net(torch.nn.Module):
    def __init__(self, nn):
        super().__init__()
        self.nn = nn

    def forward(self, x):
        o, _ = self.nn(x)
        return o


def main(out: str) -> None:
    path = resources.files("kraken").joinpath("blla.mlmodel")
    m = vgsl.TorchVGSLModel.load_model(str(path))
    m.eval()
    meta = {
        "input": list(m.input),
        "class_mapping": m.user_metadata.get("class_mapping"),
        "padding": m.user_metadata.get("hyper_params", {}).get("padding"),
        "one_channel_mode": m.one_channel_mode,
    }
    net = Net(m.nn).eval()
    x = torch.rand(1, 3, 1800, 1272)
    with torch.no_grad():
        ref = net(x)
    torch.onnx.export(
        net,
        (x,),
        out,
        input_names=["image"],
        output_names=["logits"],
        dynamic_axes={"image": {2: "h", 3: "w"}, "logits": {2: "oh", 3: "ow"}},
        opset_version=17,
        dynamo=False,
    )
    import onnxruntime as ort

    sess = ort.InferenceSession(out, providers=["CPUExecutionProvider"])
    for w in (1272, 2587):
        xx = torch.rand(1, 3, 1800, w)
        with torch.no_grad():
            r = net(xx).numpy()
        o = sess.run(None, {"image": xx.numpy()})[0]
        meta[f"max_abs_diff_w{w}"] = float(abs(o - r).max())
        meta[f"out_shape_w{w}"] = list(o.shape)
    print(json.dumps(meta, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])
