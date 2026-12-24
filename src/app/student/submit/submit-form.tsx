"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { PageCanvas, usePdfPages, useWidth } from "@/components/letter/pdf";
import type { UploadKind } from "@/lib/letter";
import { submit } from "./actions";

type Upload = { id: string; kind: string; originalName: string; mimeType: string };

function Preview({ file }: { file: Upload }) {
  const url = `/api/uploads/${file.id}`;
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [ref, width] = useWidth();
  const { pages, error } = usePdfPages(bytes);

  useEffect(() => {
    if (file.mimeType !== "application/pdf") return;
    void fetch(url).then(async (r) => r.ok && setBytes(new Uint8Array(await r.arrayBuffer())));
  }, [url, file.mimeType]);

  return (
    <div ref={ref} className="letter preview">
      {file.mimeType === "application/pdf" ? (
        error ?? pages.map((page, i) => (
          <PageCanvas key={i} page={page} scale={Math.max(0, width) / page.getViewport({ scale: 1 }).width} />
        ))
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={file.originalName} style={{ maxWidth: "100%" }} />
      )}
    </div>
  );
}

const FIELDS: { kind: UploadKind; label: string; name: string }[] = [
  { kind: "FSU_LETTER", label: "Completed FSU letter", name: "letter" },
  { kind: "STUDENT_ID", label: "Student ID card", name: "idCard" },
];

export function SubmitForm({ uploads }: { uploads: Upload[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [error, action, pending] = useActionState(submit, "");

  async function upload(kind: UploadKind, file: File) {
    setBusy(true);
    setUploadError("");
    const body = new FormData();
    body.set("kind", kind);
    body.set("file", file);
    try {
      const response = await fetch("/api/uploads", { method: "POST", body });
      if (!response.ok) setUploadError((await response.json()).error);
      else router.refresh();
    } catch {
      setUploadError("Upload failed. Try again.");
    }
    setBusy(false);
  }

  const found = (kind: string) => uploads.find((u) => u.kind === kind);

  return (
    <Card>
      <form action={action} className="form">
        {FIELDS.map(({ kind, label, name }) => {
          const file = found(kind);
          return (
            <div key={kind}>
              <label>
                {label}
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  disabled={busy || pending}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    if (chosen) void upload(kind, chosen);
                    e.target.value = "";
                  }}
                />
              </label>
              {file && (
                <>
                  <p className="soft">{file.originalName}</p>
                  <input type="hidden" name={name} value={file.id} />
                  <Preview key={file.id} file={file} />
                </>
              )}
            </div>
          );
        })}
        <p className="wide soft">PDF, JPG or PNG, up to 10 MB. You cannot change files after submitting.</p>
        {(uploadError || error) && <p className="wide error" role="alert">{uploadError || error}</p>}
        <Button primary className="wide" disabled={busy || pending || !FIELDS.every((f) => found(f.kind))}>
          Submit to Campus Admin
        </Button>
      </form>
    </Card>
  );
}