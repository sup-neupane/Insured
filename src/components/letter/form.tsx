"use client";

import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { Field } from "@/components/field";
import { letterErrors, type LetterFields } from "@/lib/letter";
import { LetterError } from "./draw";
import { buildLetter } from "./export";
import { PageCanvas, usePdfPages, useWidth } from "./pdf";
import { SignaturePad } from "./signature-pad";

type Props = { initial: LetterFields; initialRevision: number; readOnly: boolean };

const PREVIEW_DELAY = 200;

export function LetterForm({ initial, initialRevision, readOnly }: Props) {
  const [template, setTemplate] = useState<Uint8Array | null>(null);
  const [fields, setFields] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [saved, setSaved] = useState(initial);
  const [preview, setPreview] = useState<Uint8Array | null>(null);
  const [tooLong, setTooLong] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [ref, width] = useWidth();
  const { pages, error } = usePdfPages(preview);

  const dirty = fields !== saved;
  const errors = checked ? letterErrors(fields) : {};
  const reasonError = tooLong || errors.reason;

  useEffect(() => {
    fetch("/api/letter-template")
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json()).error);
        setTemplate(new Uint8Array(await response.arrayBuffer()));
      })
      .catch((e: Error) => setMessage(e.message));
  }, []);

  // The preview is the PDF itself, so it cannot differ from the download.
  useEffect(() => {
    if (!template) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      buildLetter(template, fields).then(
        (bytes) => {
          if (cancelled) return;
          setPreview(bytes);
          setTooLong("");
        },
        (e) => {
          if (cancelled) return;
          if (e instanceof LetterError) setTooLong(e.message);
          else setMessage("Could not show the letter.");
        },
      );
    }, PREVIEW_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [template, fields]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(patch: Partial<LetterFields>) {
    setFields((all) => ({ ...all, ...patch }));
    setMessage("");
  }

  async function save() {
    setBusy(true);
    const sent = fields;
    try {
      const response = await fetch("/api/draft", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fields: sent, revision }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setRevision(body.revision);
      setSaved(sent);
      setMessage("Draft saved.");
    } catch (e) {
      setMessage((e as Error).message);
    }
    setBusy(false);
  }

  async function download() {
    if (!template) return;
    setChecked(true);
    if (Object.keys(letterErrors(fields)).length > 0) {
      setMessage("Fill in the marked fields first.");
      return;
    }
    setBusy(true);
    try {
      const bytes = await buildLetter(template, fields);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: "fsu_letter_completed.pdf" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("");
    } catch (e) {
      setMessage(e instanceof LetterError ? e.message : "Could not create the PDF.");
    }
    setBusy(false);
  }

  return (
    <div className="filling">
      <Card className="stack">
        <fieldset className="stack" disabled={readOnly}>
          <div>
            <div className="date">
              <Field label="Year (B.S.)" inputMode="numeric" maxLength={4} placeholder="2083" value={fields.year}
                aria-invalid={errors.date ? true : undefined} aria-describedby="date-error"
                onChange={(e) => change({ year: e.target.value })} />
              <Field label="Month" inputMode="numeric" maxLength={2} placeholder="9" value={fields.month}
                aria-invalid={errors.date ? true : undefined} aria-describedby="date-error"
                onChange={(e) => change({ month: e.target.value })} />
              <Field label="Day" inputMode="numeric" maxLength={2} placeholder="11" value={fields.day}
                aria-invalid={errors.date ? true : undefined} aria-describedby="date-error"
                onChange={(e) => change({ day: e.target.value })} />
            </div>
            <p className="error" id="date-error" role="alert">{errors.date}</p>
          </div>
          <div>
            <label>
              Reason
              <textarea rows={5} maxLength={400} value={fields.reason}
                placeholder="अचानक भएको दुर्घटनाले मेरो दैनिक जीवन"
                aria-invalid={reasonError ? true : undefined} aria-describedby="reason-hint reason-error"
                onChange={(e) => change({ reason: e.target.value })} />
            </label>
            <p className="soft" id="reason-hint">The letter continues your sentence with “अप्ठ्यारो बनाएको छ।”</p>
            <p className="error" id="reason-error" role="alert">{reasonError}</p>
          </div>
          <div>
            <div className="row sp">
              <b>Signature</b>
              {!readOnly && (
                <Button type="button" disabled={fields.signature.length === 0} onClick={() => change({ signature: [] })}>
                  Clear
                </Button>
              )}
            </div>
            <SignaturePad
              strokes={fields.signature}
              disabled={readOnly}
              invalid={Boolean(errors.signature)}
              describedBy="signature-error"
              onChange={(next) => {
                setFields((all) => {
                  const signature = next(all.signature);
                  return signature === all.signature ? all : { ...all, signature };
                });
                setMessage("");
              }}
            />
            <p className="error" id="signature-error" role="alert">{errors.signature}</p>
          </div>
          <Field label="Name" maxLength={80} autoComplete="name" value={fields.name} error={errors.name}
            onChange={(e) => change({ name: e.target.value })} />
        </fieldset>
        <div className="row">
          <Button primary type="button" onClick={download} disabled={busy || !template}>Download PDF</Button>
          {!readOnly && <Button type="button" onClick={save} disabled={busy || !dirty}>Save draft</Button>}
          {!readOnly && <ButtonLink href="/student/submit" onClick={(e) => {
            if (dirty && !confirm("Leave without saving?")) e.preventDefault();
          }}>Next: upload</ButtonLink>}
        </div>
        <p className="soft" role="status">{message || error}</p>
      </Card>

      <div ref={ref} aria-label="Preview of the letter" role="img">
        {pages.map((page, i) => (
          <div key={i} className="scroller">
            <PageCanvas page={page} scale={Math.max(0, width - 3) / page.getViewport({ scale: 1 }).width} />
          </div>
        ))}
      </div>
    </div>
  );
}
