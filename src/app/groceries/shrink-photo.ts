import { RECEIPT_MAX_SIDE_PX } from "./receipt-schema";

/** Re-encodes a photo as a small JPEG: cheaper to read, within the upload limit, and no GPS data. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, RECEIPT_MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas 2d context unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("photo encoding failed"))), "image/jpeg", 0.8),
    );
  } finally {
    bitmap.close();
  }
}
