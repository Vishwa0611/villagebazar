/**
 * File storage with strict validation. This build uses a local-disk adapter (UPLOAD_DIR).
 * To use S3-compatible storage, replace `put`/`get` below with the AWS SDK (same signatures).
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ApiError } from "@/lib/router";

const MAX_BYTES = 5 * 1024 * 1024;
const dir = () => path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR || "./uploads");

const SIGNATURES: { ext: string; mime: string; test: (b: Buffer) => boolean }[] = [
  { ext: "jpg", mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", mime: "image/png", test: (b) => b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" },
  { ext: "webp", mime: "image/webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { ext: "pdf", mime: "application/pdf", test: (b) => b.subarray(0, 4).toString() === "%PDF" },
];

/** `visibility: private` = KYC/legal documents (owner + admin only). */
export async function saveUpload(file: File, ownerId: string, visibility: "public" | "private", imagesOnly = false) {
  if (file.size === 0) throw new ApiError(400, "Empty file");
  if (file.size > MAX_BYTES) throw new ApiError(400, "File too large (max 5 MB)");
  const buf = Buffer.from(await file.arrayBuffer());
  const sig = SIGNATURES.find((s) => s.test(buf));
  if (!sig || (imagesOnly && sig.ext === "pdf")) throw new ApiError(400, imagesOnly ? "Only JPG, PNG or WebP images are allowed" : "Only JPG, PNG, WebP or PDF files are allowed");
  const name = visibility === "private" ? `${ownerId}_${crypto.randomUUID()}.${sig.ext}` : `${crypto.randomUUID()}.${sig.ext}`;
  const sub = visibility === "private" ? "private" : "public";
  await fs.mkdir(path.join(/*turbopackIgnore: true*/ dir(), sub), { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ dir(), sub, name), buf);
  return { url: visibility === "private" ? `/api/v1/files/private/${name}` : `/api/v1/files/${name}`, name };
}

export async function readUpload(visibility: "public" | "private", name: string) {
  if (!/^[A-Za-z0-9_.-]+$/.test(name) || name.includes("..")) throw new ApiError(400, "Bad file name");
  try {
    const data = await fs.readFile(path.join(/*turbopackIgnore: true*/ dir(), visibility, name));
    const ext = name.split(".").pop()!;
    return { data, mime: SIGNATURES.find((s) => s.ext === ext)?.mime ?? "application/octet-stream" };
  } catch {
    throw new ApiError(404, "File not found");
  }
}
