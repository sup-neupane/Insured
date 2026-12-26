"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { LetterError } from "@/components/letter/draw";
import { buildOfficeLetter } from "@/components/letter/office-export";
import { PageCanvas, usePdfPages, useWidth } from "@/components/letter/pdf";
import { SignaturePad } from "@/components/letter/signature-pad";
import { OFFICE_FORM, officeErrors, type OfficeField, type OfficeForm, type OfficeValues } from "@/lib/office-forms";

const PREVIEW_DELAY = 200;

async function load(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error((await response.json()).error);
  return new Uint8Array(await response.arrayBuffer());
}

type Props = {
  form: OfficeForm;
  title: string;
  values: OfficeValues;
  onChange: (change: (values: OfficeValues) => OfficeValues) => void;
  onDone: (file: File) => void;
  onCancel: () => void;
};

/** An office's letter as a form with a live preview. Nothing leaves the browser before the approval. */
export function OfficeLetterForm({ form, title, values, onChange, onDone, onCancel }: Props) {
  const { fields, fileName, signature } = OFFICE_FORM[form];
  const [assets, setAssets] = useState<{ template: Uint8Array; stamp: Uint8Array | null } | null>(null);
  const [preview, setPreview] = useState<Uint8Array | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [ref, width] = useWidth();
  const { pages, error } = usePdfPages(preview);
  const errors = checked ? officeErrors(form, values) : {};

  useEffect(() => {
    let cancelled = false;
    Promise.all([load(`/api/letter-template?form=${form}`), form === "TU" ? load("/api/stamp") : null]).then(
      ([template, stamp]) => !cancelled && setAssets({ template, stamp }),
      (e: Error) => !cancelled && setMessage(e.message || "Could not load the letter."),
    );
    return () => {
      cancelled = true;
    };
  }, [form]);

  // The preview is the PDF itself, so it cannot differ from the file that is sent.
  useEffect(() => {
    if (!assets) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      buildOfficeLetter(form, assets.template, values, assets.stamp).then(
        (bytes) => {
          if (cancelled) return;
          setPreview(bytes);
          setMessage("");
        },
        (e) => !cancelled && setMessage(e instanceof LetterError ? e.message : "Could not show the letter."),
      );
    }, PREVIEW_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [assets, form, values]);

  async function finish() {
    if (!assets) return;
    setChecked(true);
    if (Object.keys(officeErrors(form, values)).length > 0) {
      setMessage("Fill in the marked fields first.");
      return;
    }
    setBusy(true);
    try {
      const bytes = await buildOfficeLetter(form, assets.template, values, assets.stamp);
      onDone(new File([bytes as BlobPart], fileName, { type: "application/pdf" }));
    } catch (e) {
      setMessage(e instanceof LetterError ? e.message : "Could not create the PDF.");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h3>{title}</h3>
      <div className="filling">
        <div className="stack">
          {fields.map((field) => (
            <OfficeInput
              key={field.name} field={field} value={values.text[field.name] ?? ""} error={errors[field.name]}
              onChange={(value) => onChange((all) => ({ ...all, text: { ...all.text, [field.name]: value } }))}
            />
          ))}
          {signature && (
            <div>
              <div className="row sp">
                <b>{signature}</b>
                <Button type="button" disabled={values.signature.length === 0}
                  onClick={() => onChange((all) => ({ ...all, signature: [] }))}>
                  Clear
                </Button>
              </div>
              <SignaturePad
                strokes={values.signature} disabled={false} invalid={Boolean(errors.signature)} describedBy="office-signature-error"
                onChange={(next) => onChange((all) => {
                  const strokes = next(all.signature);
                  return strokes === all.signature ? all : { ...all, signature: strokes };
                })}
              />
              <p className="error" id="office-signature-error" role="alert">{errors.signature}</p>
            </div>
          )}
          {form === "TU" && <p className="soft">The stamp of the directorate is already on the letter.</p>}
        </div>
        <div ref={ref} className="stack" aria-label="Preview of the letter" role="img">
          {pages.map((page, i) => (
            <div key={i} className="scroller">
              <PageCanvas page={page} scale={Math.max(0, width - 3) / page.getViewport({ scale: 1 }).width} />
            </div>
          ))}
        </div>
      </div>
      <p className={message || error ? "error" : "soft"} role="status">{message || error}</p>
      <div className="row">
        <Button type="button" primary disabled={busy || !assets} onClick={finish}>Continue</Button>
        <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function OfficeInput({ field, value, error, onChange }: {
  field: OfficeField; value: string; error?: string; onChange: (value: string) => void;
}) {
  const id = useId();
  const label = field.optional ? `${field.label} (optional)` : field.label;
  const described = { "aria-label": label, "aria-invalid": error ? true : undefined, "aria-describedby": `${id}-hint ${id}-error` };
  const hint = <p className="soft" id={`${id}-hint`}>{field.hint}</p>;
  if (field.type !== "select" && field.type !== "lines")
    return (
      <div>
        <Field label={label} value={value} error={error} maxLength={field.max} placeholder={field.placeholder}
          autoComplete="off" onChange={(e) => onChange(e.target.value)} />
        {field.hint && hint}
      </div>
    );
  return (
    <div>
      <label>
        {label}
        {field.type === "select" ? (
          <select value={value} {...described} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose</option>
            {field.options!.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        ) : (
          <textarea rows={4} maxLength={field.max} value={value} {...described} onChange={(e) => onChange(e.target.value)} />
        )}
      </label>
      {field.hint && hint}
      <p className="error" id={`${id}-error`} role="alert">{error}</p>
    </div>
  );
}
