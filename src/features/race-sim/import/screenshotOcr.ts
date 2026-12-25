import workerPath from "tesseract.js/dist/worker.min.js?url";
import { locateStatHeader, statNumberCrops, characterCrop } from "./statCrop";
import { resemblesDetailsScreenshot } from "../../../data/screenshotImport";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";

export async function recognizeScreenshot(
  file: Blob,
  signal: AbortSignal,
  onProgress: (message: string) => void,
) {
  const { createWorker, PSM } = await import("tesseract.js");
  signal.throwIfAborted();
  // Worker, WASM, and English model data are served from the app.
  // Image bytes are passed only to a local browser worker.
  const worker = await createWorker("eng", 1, {
    workerPath: new URL(workerPath, window.location.href).href,
    corePath: new URL(corePath, window.location.href).href,
    workerBlobURL: false,
    langPath: new URL("./ocr/", document.baseURI).href,
    logger: ({ status, progress }) => {
      if (!signal.aborted) onProgress(progress > 0 ? `${status} (${Math.round(progress * 100)}%)` : status);
    },
    errorHandler: () => { /* rejected worker promises are handled by caller */ },
  });
  const cancel = () => { void worker.terminate(); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const { data } = await worker.recognize(file);
    signal.throwIfAborted();
    const statCandidates: (string | null)[] = [];
    let cardText = "";
    // Require recognizable details-page text before the layout-specific scan.
    if (resemblesDetailsScreenshot(data.text)) {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.drawImage(bitmap, 0, 0);
        const bounds = locateStatHeader(context.getImageData(0, 0, canvas.width, canvas.height));
        const crops = statNumberCrops(canvas, bounds);
        if (bounds) {
          const card = characterCrop(canvas, bounds);
          if (card) {
            await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
            const recognized = await worker.recognize(card);
            if (recognized.data.confidence >= 65) cardText = recognized.data.text;
          }
        }
        if (crops.length) {
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: "0123456789" });
          for (const [index, crop] of crops.entries()) {
            signal.throwIfAborted();
            onProgress(`Reading stat ${index + 1} of 5`);
            const recognized = await worker.recognize(crop);
            const value = recognized.data.text.trim();
            statCandidates.push(recognized.data.confidence >= 70 && /^\d{1,4}$/.test(value) && +value > 0 && +value <= 2000 ? value : null);
          }
        }

      }
      bitmap.close();
    }
    return { text: data.text, confidence: data.confidence, statCandidates, cardText };
  } finally {
    signal.removeEventListener("abort", cancel);
    await worker.terminate();
  }
}
