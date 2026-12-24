import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { cleanName, validateFile } from "@/server/files/validate";

async function pdf(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return doc.save();
}

describe("validateFile", () => {
  test("accepts a PDF and records a checksum", async () => {
    const meta = await validateFile("a.pdf", await pdf(1));
    expect(meta.mimeType).toBe("application/pdf");
    expect(meta.sha256).toHaveLength(64);
  });
  test("rejects wrong content, extension, size, pages and corrupt files", async () => {
    const good = await pdf(1);
    await expect(validateFile("a.pdf", new TextEncoder().encode("hello"))).rejects.toThrow("Only PDF");
    await expect(validateFile("a.png", good)).rejects.toThrow("extension");
    await expect(validateFile("a.pdf", new Uint8Array(10 * 1024 * 1024 + 1))).rejects.toThrow("10 MB");
    await expect(validateFile("a.pdf", await pdf(11))).rejects.toThrow("pages");
    await expect(validateFile("a.pdf", good.slice(0, 100))).rejects.toThrow("corrupt");
  });
  test("cleans names", () => {
    expect(cleanName("../../etc/परिचय.pdf")).toBe("परिचय.pdf");
    expect(() => cleanName("...")).toThrow();
  });
});