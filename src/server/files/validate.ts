import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { MAX_FILE_BYTES, MAX_PAGES } from "@/lib/letter";

export class FileError extends Error {}

const TYPES = [
  { mime: "application/pdf", ext: ["pdf"], magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "image/jpeg", ext: ["jpg", "jpeg"], magic: [0xff, 0xd8, 0xff] },
  { mime: "image/png", ext: ["png"], magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const safe = base.normalize("NFC").replace(/[\p{Cc}\p{Cf}"<>:|?*]/gu, (c) =>
    c === "\u200c" || c === "\u200d" ? c : "",
  ).replace(/^\.+/, "").trim();
  if (!safe) throw new FileError("The file name is not usable.");
  const dot = safe.lastIndexOf(".");
  return safe.length <= 120 || dot < 0 ? safe.slice(0, 120) : safe.slice(0, 110) + safe.slice(dot);
}

export async function validateFile(name: string, bytes: Uint8Array) {
  if (bytes.length === 0) throw new FileError("The file is empty.");
  if (bytes.length > MAX_FILE_BYTES) throw new FileError("The file is larger than 10 MB.");

  const originalName = cleanName(name);
  const type = TYPES.find((t) => t.magic.every((byte, i) => bytes[i] === byte));
  if (!type) throw new FileError("Only PDF, JPG and PNG files are accepted.");
  const ext = originalName.split(".").pop()?.toLowerCase() ?? "";
  if (!type.ext.includes(ext)) throw new FileError("The file extension does not match its content.");

  if (type.mime === "application/pdf") await checkPdf(bytes);
  const buffer = Buffer.from(bytes);
  if (type.mime === "image/png" && (buffer.toString("latin1", 12, 16) !== "IHDR" || !buffer.includes("IEND")))
    throw new FileError("The image is corrupt.");
  if (type.mime === "image/jpeg" && buffer.lastIndexOf(Buffer.from([0xff, 0xd9])) < 0)
    throw new FileError("The image is corrupt.");

  return describeFile(originalName, type.mime, bytes);
}

/** What a document row records. Call directly only for files the server made itself. */
export function describeFile(name: string, mimeType: string, bytes: Uint8Array) {
  return {
    originalName: cleanName(name),
    mimeType,
    sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

async function checkPdf(bytes: Uint8Array) {
  let pages: number;
  try {
    const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    pages = pdf.getPageCount();
  } catch (error) {
    const encrypted = /encrypted/i.test((error as Error).message);
    throw new FileError(encrypted ? "Password-protected PDFs are not accepted." : "The PDF is corrupt.");
  }
  if (pages < 1 || pages > MAX_PAGES) throw new FileError(`A PDF can have 1 to ${MAX_PAGES} pages.`);
}