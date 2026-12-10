# blla.onnx — the line markup model

Kraken's standard baseline markup model (`blla.mlmodel` from the `kraken` 7.2 package), converted to ONNX. It is run by `scripts/markup.mjs` (Imennyk's segmenter, `docs/markup.md` in the repository).

- **Provenance:** Kraken, © Benjamin Kiessling, <https://github.com/mittagessen/kraken>. The package is distributed under the Apache License 2.0; the authors gave no separate license for the weights — the file lies inside the package under the same license.
- **How obtained:** `probes/segmenter/python/export_blla_onnx.py` of the Imennyk repository (kraken 7.2, PyTorch 2.14 CPU, `torch.onnx`, opset 17, dynamic height and width). Output is logits without sigmoid: `image` float32 [1, 3, H, W] (RGB 0–1, inverted `max − x`) → `logits` [1, 4, H/4, W/4]; channels: line start, line end, baseline, text region. ONNX reproduces PyTorch with a probability difference ≤ 0.04 (probe report L1).
- **sha256:** `da07338eaa5f4f38dfe475855230086795e08e2911c53d515f875c6c9de410c9` (5,079,479 bytes).
