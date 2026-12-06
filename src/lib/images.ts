import { api, isTauri } from "./api";

const MAX_SIDE = 2000;

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * Shrink big images (long side ≤ 2000 px). Screenshots stay PNG while small;
 * photos and large images become JPEG. GIFs are kept as they are.
 */
export async function compress(blob: Blob, name: string): Promise<{ blob: Blob; name: string }> {
  if (blob.type === "image/gif" || blob.type === "image/svg+xml") return { blob, name };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return { blob, name };
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const isPng = blob.type === "image/png";
  if (scale === 1 && blob.size < 1.5 * 1024 * 1024) return { blob, name };
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { blob, name };
  const keepPng = isPng && blob.size < 3 * 1024 * 1024;
  if (!keepPng) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = keepPng ? "image/png" : "image/jpeg";
  const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.86));
  if (!out) return { blob, name };
  const stem = (name.replace(/\.[^.]+$/, "") || "image").slice(0, 40);
  return { blob: out, name: `${stem}.${keepPng ? "png" : "jpg"}` };
}

/** Save an image into an asset folder ("projects/<pid>/assets" or "ideas/assets"). In the app the
 *  bytes go to the native side as they are and are shrunk there; the browser preview shrinks here. */
export async function saveImage(dir: string, blob: Blob, name: string): Promise<string> {
  if (isTauri) return api.assetWriteImage(dir, name || "image.png", new Uint8Array(await blob.arrayBuffer()));
  const c = await compress(blob, name || "image.png");
  return api.assetWrite(dir, c.name, await blobToBase64(c.blob));
}

/** Pick image files from disk and save them; returns relative paths. */
export async function pickAndSaveImages(dir: string, title: string): Promise<string[]> {
  const paths = await api.pickImages(title);
  const out: string[] = [];
  // One at a time: a few big photos at once used to pile up in memory.
  for (const p of paths) {
    if (isTauri) {
      out.push(await api.assetImportImage(dir, p));
      continue;
    }
    const name = p.split(/[\\/]/).pop() || "image.png";
    const ext = name.split(".").pop()?.toLowerCase() ?? "png";
    const type = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "gif" ? "image/gif" : `image/${ext}`;
    const b64 = await api.fileReadBase64(p);
    out.push(await saveImage(dir, base64ToBlob(b64, type), name));
  }
  return out;
}

export const isImagePath = (p: string) => /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(p);
