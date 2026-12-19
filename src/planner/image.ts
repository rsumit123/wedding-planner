const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
const MAX_EDGE = 2000;

/**
 * Shrinks a phone photo before upload (longest edge 2000px, JPEG 0.82) so receipts upload
 * fast on mobile data and stay readable. Also turns iPhone HEIC into JPEG when the browser
 * can decode it. Small JPEG/PNG/WebP files pass through untouched.
 */
export async function prepareImage(file: File): Promise<File> {
  const small = file.size < 1.2 * 1024 * 1024;
  if (ALLOWED.includes(file.type) && small) return file;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    if (ALLOWED.includes(file.type)) return file;
    throw new Error("This photo format isn’t supported here — please choose a JPG or PNG.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    if (ALLOWED.includes(file.type)) return file;
    throw new Error("Couldn’t read this photo — please choose a JPG or PNG.");
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) return file;
  if (ALLOWED.includes(file.type) && blob.size >= file.size) return file;
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
}
