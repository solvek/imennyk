// The Node side of the batch reading: sharp decodes a scan once into grey pixels and cuts the
// crops of the plan from them, with the marks of overlaySvg (confession-batch.ts) drawn on white
// margins. sharp comes from node_modules or from the runtime folder, as for the markup.
import { loadSharp } from "../markup/node.ts";
import { type BatchCrop, type CutImage, overlaySvg } from "./confession-batch.ts";

/** A decoded scan: its size and the crops cut from it. */
export interface OpenedScan {
  readonly width: number;
  readonly height: number;
  cut(crops: readonly BatchCrop[]): Promise<CutImage[]>;
}

/** Opens scans for cutting. */
export type ScanOpener = (bytes: Uint8Array) => Promise<OpenedScan>;

/** The opener on sharp; `quality` is the JPEG quality of the crops. */
export async function sharpOpener(runtimeDir: string, quality: number): Promise<ScanOpener> {
  const sharp = await loadSharp(runtimeDir);
  return async (bytes) => {
    // One decoding per scan, grey: a spread of 6000 × 4600 is 28 MB of pixels.
    const { data, info } = await sharp(bytes, { autoOrient: false })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const raw = { width: info.width, height: info.height, channels: info.channels };
    return {
      width: info.width,
      height: info.height,
      async cut(crops) {
        const images: CutImage[] = [];
        for (const crop of crops) {
          const base = await sharp(data, { raw })
            .extract({ left: crop.x, top: crop.y, width: crop.w, height: crop.h })
            .resize(crop.outW, crop.outH, { kernel: "lanczos3", fit: "fill" })
            .extend({
              left: crop.left,
              right: crop.right,
              background: { r: 255, g: 255, b: 255 },
            })
            .toColourspace("srgb")
            .png({ compressionLevel: 1 })
            .toBuffer();
          const out = await sharp(base)
            .composite([{ input: Buffer.from(overlaySvg(crop)), top: 0, left: 0 }])
            .jpeg({ quality })
            .toBuffer();
          images.push({ crop, bytes: new Uint8Array(out) });
        }
        return images;
      },
    };
  };
}
