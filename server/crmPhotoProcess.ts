import sharp from "sharp";

export const CRM_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const HEIC = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);

export async function normalizeCrmPhoto(
  buffer: Buffer,
  mimetype: string
): Promise<{ buffer: Buffer; mimetype: string; ext: ".jpg" | ".png" | ".webp" }> {
  let pipeline = sharp(buffer, { failOn: "none" });
  if (HEIC.has(mimetype.toLowerCase()) || looksHeic(buffer)) {
    pipeline = sharp(buffer, { failOn: "none" }).rotate();
  } else {
    pipeline = pipeline.rotate();
  }

  const meta = await pipeline.metadata();
  const width = meta.width ?? 0;
  if (width > 2560) {
    pipeline = pipeline.resize({ width: 2560, withoutEnlargement: true });
  }

  const preferWebp = mimetype === "image/webp";
  const preferPng = mimetype === "image/png";

  const encode = async (quality: number): Promise<{ buffer: Buffer; mimetype: string; ext: ".jpg" | ".png" | ".webp" }> => {
    if (preferPng) {
      const out = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      return { buffer: out, mimetype: "image/png", ext: ".png" };
    }
    if (preferWebp) {
      const out = await pipeline.webp({ quality }).toBuffer();
      return { buffer: out, mimetype: "image/webp", ext: ".webp" };
    }
    const out = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
    return { buffer: out, mimetype: "image/jpeg", ext: ".jpg" };
  };

  let quality = 88;
  let result = await encode(quality);
  while (result.buffer.length > CRM_PHOTO_MAX_BYTES && quality > 42) {
    quality -= 8;
    result = await encode(quality);
  }
  if (result.buffer.length > CRM_PHOTO_MAX_BYTES && !preferPng) {
    const smaller = sharp(result.buffer).resize({ width: 1920, withoutEnlargement: true });
    const out = await smaller.jpeg({ quality: 78, mozjpeg: true }).toBuffer();
    result = { buffer: out, mimetype: "image/jpeg", ext: ".jpg" };
  }
  while (result.buffer.length > CRM_PHOTO_MAX_BYTES && quality > 32) {
    quality -= 6;
    result = await encode(quality);
  }
  if (result.buffer.length > CRM_PHOTO_MAX_BYTES) {
    throw new Error("照片壓縮後仍超過 5MB，請換一張較小的圖");
  }
  return result;
}

function looksHeic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  const brand = buf.subarray(4, 8).toString("ascii");
  if (brand !== "ftyp") return false;
  const type = buf.subarray(8, 12).toString("ascii");
  return type.startsWith("heic") || type.startsWith("heif") || type.startsWith("mif1");
}