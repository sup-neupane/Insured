import "server-only";
import { MAX_FILE_BYTES } from "@/lib/letter";
import { getViewer, type Viewer } from "./authorization";
import { describeError } from "./log";
import { FileError } from "./files/validate";
import { ReviewError } from "./review/service";
import { StudentError } from "./student/service";

export const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function apiViewer(request: Request, onlyStudent = true): Promise<Viewer | Response> {
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    // `Origin: null` and other unparsable values are refused, not thrown on.
    if (!origin || URL.parse(origin)?.host !== host) return fail(403, "Cross-site request refused.");
  }
  const viewer = await getViewer();
  if (!viewer) return fail(401, "Log in again.");
  if (viewer.mustChangePassword || (onlyStudent && viewer.role !== "STUDENT"))
    return fail(403, "Not allowed.");
  return viewer;
}

/** Reads at most `limit` bytes, whatever Content-Length claims. */
export async function readCapped(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new FileError("The upload is too large.");
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** A form with files that are together at most `limit` bytes. */
export async function readUploadForm(request: Request, limit = MAX_FILE_BYTES): Promise<FormData> {
  const raw = await readCapped(request, limit + 64 * 1024);
  try {
    return await new Response(raw, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    throw new FileError("The upload is not valid.");
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof FileError) return fail(400, error.message);
  if (error instanceof ReviewError) return fail(error.status, error.message);
  if (error instanceof StudentError) return fail(409, error.message);
  console.error(describeError(error));
  return fail(500, "Something went wrong.");
}

export function fileResponse(file: { body: BodyInit; mimeType: string; originalName: string }) {
  const disposition = file.mimeType === "application/pdf" ? "attachment" : "inline";
  return new Response(file.body, {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}