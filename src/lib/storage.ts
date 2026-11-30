import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import { getS3Config, s3PutObject, s3GetObject, s3DeleteObject } from "@/lib/s3";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".txt",
  ".csv",
  ".docx",
  ".xlsx",
]);

export function getStorageBackendName(): "s3-cloud" | "local-disk" {
  return getS3Config() ? "s3-cloud" : "local-disk";
}

export function assertStorageReady(): void {
  if (process.env.NODE_ENV === "production" && !getS3Config()) {
    throw new Error("Durable document storage is not configured. Configure S3 before enabling document uploads in production.");
  }
}

export function getUploadDir(): string {
  const configured = process.env.UPLOAD_DIR || "./uploads";
  return path.resolve(process.cwd(), configured);
}

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB || "10");
  return (Number.isFinite(mb) && mb > 0 ? mb : 10) * 1024 * 1024;
}

export function validateUploadFile(fileName: string, mimeType: string, sizeBytes: number): string | null {
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `Unsupported file extension "${ext}". Allowed: PDF, PNG, JPG, WEBP, TXT, CSV, DOCX, XLSX.`;
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType) && mimeType !== "application/octet-stream") {
    return `Unsupported file type "${mimeType}".`;
  }
  const maxBytes = getMaxUploadBytes();
  if (sizeBytes <= 0 || sizeBytes > maxBytes) {
    return `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`;
  }
  return null;
}

export async function saveUploadedFile(
  fileName: string,
  buffer: Buffer,
  mimeType = "application/octet-stream"
): Promise<string> {
  assertStorageReady();
  const ext = path.extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, "");
  const storageKey = `${Date.now()}-${crypto.randomUUID()}${ext}`;

  const s3 = getS3Config();
  if (s3) {
    await s3PutObject(s3, storageKey, buffer, mimeType);
    return storageKey;
  }

  const dir = getUploadDir();
  await fs.mkdir(dir, { recursive: true });
  const fullPath = path.join(dir, storageKey);
  await fs.writeFile(fullPath, buffer);
  return storageKey;
}

export async function readUploadedFile(storageKey: string): Promise<Buffer> {
  assertStorageReady();
  const safeKey = path.basename(storageKey);
  const s3 = getS3Config();
  if (s3) {
    return s3GetObject(s3, safeKey);
  }
  const fullPath = path.join(getUploadDir(), safeKey);
  return fs.readFile(fullPath);
}

export async function deleteUploadedFile(storageKey: string): Promise<void> {
  assertStorageReady();
  const safeKey = path.basename(storageKey);
  const s3 = getS3Config();
  if (s3) {
    await s3DeleteObject(s3, safeKey);
    return;
  }
  try {
    const fullPath = path.join(getUploadDir(), safeKey);
    await fs.unlink(fullPath);
  } catch {
    // Ignore if already removed
  }
}

export async function extractDocumentText(
  fileName: string,
  mimeType: string,
  buffer: Buffer
): Promise<{ text: string | null; status: "indexed" | "none" }> {
  const ext = path.extname(fileName).toLowerCase();

  try {
    if (ext === ".txt" || ext === ".csv" || mimeType === "text/plain" || mimeType === "text/csv") {
      const text = buffer.toString("utf-8").trim().slice(0, 25000);
      return { text: text || null, status: text ? "indexed" : "none" };
    }

    if (ext === ".pdf" || mimeType === "application/pdf") {
      const pdfMod = await import("pdf-parse");
      const pdfParseFn =
        typeof pdfMod.default === "function"
          ? pdfMod.default
          : (pdfMod as unknown as (data: Buffer) => Promise<{ text?: string }>);
      const parsed = await pdfParseFn(buffer);
      const text = (parsed.text || "").replace(/\s+/g, " ").trim().slice(0, 25000);
      return { text: text || null, status: text ? "indexed" : "none" };
    }

    if (
      ext === ".docx" ||
      mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || "").trim().slice(0, 25000);
      return { text: text || null, status: text ? "indexed" : "none" };
    }

    if (
      ext === ".xlsx" ||
      mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ) {
      const wb = XLSX.read(buffer, { type: "buffer" });
      const chunks: string[] = [];
      for (const sheetName of wb.SheetNames.slice(0, 5)) {
        const ws = wb.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(ws);
        if (csv.trim()) chunks.push(`[Sheet: ${sheetName}]\n${csv.trim()}`);
      }
      const text = chunks.join("\n\n").slice(0, 25000);
      return { text: text || null, status: text ? "indexed" : "none" };
    }
  } catch (err) {
    console.warn(`Text extraction skipped for ${fileName}:`, err);
  }

  return { text: null, status: "none" };
}
