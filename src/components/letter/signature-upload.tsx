"use client";

import { useId, useState } from "react";
import { Button } from "@/components/button";
import { readSignature, SignatureError } from "./signature-image";

type Props = {
  label?: string;
  /** A PNG data URL, or empty. */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
};

/** Upload a picture of a signature. The paper around it is removed. */
export function SignatureUpload({ label = "Signature", value, onChange, disabled, error }: Props) {
  const id = useId();
  const [problem, setProblem] = useState("");
  const shown = problem || error;

  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setProblem("");
    try {
      onChange(await readSignature(file));
    } catch (e) {
      setProblem(e instanceof SignatureError ? e.message : "Could not read the image.");
    }
    input.value = ""; // so that the same file can be chosen again
  }

  return (
    <div>
      <label>
        {label}
        <input type="file" accept=".jpg,.jpeg,.png" disabled={disabled} aria-invalid={shown ? true : undefined}
          aria-describedby={`${id}-hint ${id}-error`} onChange={(e) => void choose(e.currentTarget)} />
      </label>
      <p className="soft" id={`${id}-hint`}>A photo or scan of your signature in dark ink on plain, light paper. JPG or PNG.</p>
      {value && (
        <div className="row sp signed">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Your signature" />
          <Button type="button" disabled={disabled} onClick={() => onChange("")}>Remove</Button>
        </div>
      )}
      <p className="error" id={`${id}-error`} role="alert">{shown}</p>
    </div>
  );
}
