# blla.onnx — модель розмітки рядків

Стандартна модель розмітки базових ліній Kraken (`blla.mlmodel` з пакета `kraken` 7.2), переведена в ONNX. Її запускає `scripts/markup.mjs` (сегментатор Іменника, `docs/markup.md` у репозиторії).

- **Походження:** Kraken, © Benjamin Kiessling, <https://github.com/mittagessen/kraken>. Пакет поширюється під Apache License 2.0; окремої ліцензії на ваги автори не вказали — файл лежить усередині пакета під тією ж ліцензією.
- **Як отримано:** `probes/segmenter/python/export_blla_onnx.py` репозиторію Іменника (kraken 7.2, PyTorch 2.14 CPU, `torch.onnx`, opset 17, динамічні висота й ширина). Вихід — логіти без сигмоїди: `image` float32 [1, 3, H, W] (RGB 0–1, обернений `max − x`) → `logits` [1, 4, H/4, W/4]; канали: початок рядка, кінець рядка, базова лінія, область тексту. ONNX відтворює PyTorch з різницею ймовірностей ≤ 0,04 (звіт проби L1).
- **sha256:** `da07338eaa5f4f38dfe475855230086795e08e2911c53d515f875c6c9de410c9` (5 079 479 байтів).
