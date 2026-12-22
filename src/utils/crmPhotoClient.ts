const MAX_BYTES = 5 * 1024 * 1024;

async function fileToImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("無法讀取圖片"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("圖片壓縮失敗"))),
      type,
      quality
    );
  });
}

/** 瀏覽器可預覽的格式先壓到 ≤5MB；HEIC 等交後端轉換。 */
export async function prepareCrmPhotoFile(file: File): Promise<File> {
  if (file.size <= MAX_BYTES) return file;
  const mime = file.type.toLowerCase();
  if (!mime.startsWith("image/") || mime.includes("heic") || mime.includes("heif")) {
    return file;
  }
  const img = await fileToImage(file);
  const maxW = 2560;
  const scale = img.width > maxW ? maxW / img.width : 1;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, w, h);

  const outType = mime === "image/png" ? "image/png" : mime === "image/webp" ? "image/webp" : "image/jpeg";
  let quality = 0.88;
  let blob = await canvasToBlob(canvas, outType, quality);
  while (blob.size > MAX_BYTES && quality > 0.45) {
    quality -= 0.08;
    blob = await canvasToBlob(canvas, outType, quality);
  }
  if (blob.size > MAX_BYTES && outType !== "image/png") {
    blob = await canvasToBlob(canvas, "image/jpeg", 0.72);
  }
  if (blob.size >= file.size) return file;
  const ext = outType === "image/png" ? ".png" : outType === "image/webp" ? ".webp" : ".jpg";
  const base = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${base}${ext}`, { type: blob.type });
}