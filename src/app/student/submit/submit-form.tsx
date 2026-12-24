"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FilePreview } from "@/components/file-preview";
import type { UploadKind } from "@/lib/letter";
import { submit } from "./actions";

type Upload = { id: string; kind: string; originalName: string; mimeType: string };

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
                  <FilePreview
                    key={file.id}
                    url={`/api/uploads/${file.id}`}
                    mimeType={file.mimeType}
                    name={file.originalName}
                  />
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