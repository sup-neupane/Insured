import { MAX_REQUEST_BYTES, requestSchema, slipField } from "@/lib/request";
import { apiViewer, errorResponse, fail, readUploadForm } from "@/server/http";
import { submitRequest } from "@/server/request/service";

/** A form with `request` (JSON) and one optional file per test. Any other file is ignored. */
export async function POST(request: Request) {
  const viewer = await apiViewer(request);
  if (viewer instanceof Response) return viewer;
  try {
    const form = await readUploadForm(request, MAX_REQUEST_BYTES);
    const parsed = requestSchema.safeParse(parseJson(form.get("request")));
    if (!parsed.success) return fail(400, "Choose a hospital and write the name of every test.");
    const tests = await Promise.all(parsed.data.tests.map(async (test, index) => {
      const file = form.get(slipField(index));
      return file instanceof File
        ? { ...test, slip: { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } }
        : test;
    }));
    await submitRequest(viewer, { ...parsed.data, tests });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Swallows the parser's error, which would quote the medical text it failed on. */
function parseJson(text: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}
