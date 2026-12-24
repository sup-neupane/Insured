"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { MAX_FILE_BYTES } from "@/lib/letter";
import { MAX_REQUEST_BYTES, MAX_TEST_NAME, MAX_TESTS, slipField } from "@/lib/request";
import { MAX_COMMENT } from "@/lib/review";

type Test = { name: string; kept: { id: string; name: string } | null };
type Row = Test & { key: number; file: File | null };

type Props = {
  hospitals: { id: string; name: string }[];
  /** Whether an earlier request was refused, so the student is correcting it. */
  again: boolean;
  initialHospital: string;
  initialTests: Test[];
};

export function RequestForm({ hospitals, again, initialHospital, initialTests }: Props) {
  const router = useRouter();
  const [hospitalId, setHospitalId] = useState(initialHospital);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>(() =>
    (initialTests.length > 0 ? initialTests : [{ name: "", kept: null }])
      .map((test, key) => ({ ...test, key, file: null })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = (key: number, next: Partial<Row>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...next } : row)));
  const add = () =>
    setRows((all) => [...all, { key: Math.max(...all.map((row) => row.key)) + 1, name: "", kept: null, file: null }]);

  async function send() {
    const sizes = rows.map(({ file }) => file?.size ?? 0);
    if (sizes.some((size) => size > MAX_FILE_BYTES)) return setError("A doctor's slip can have up to 10 MB.");
    if (sizes.reduce((sum, size) => sum + size, 0) > MAX_REQUEST_BYTES)
      return setError("The doctor's slips can have up to 30 MB together.");

    setBusy(true);
    setError("");
    const body = new FormData();
    body.set("request", JSON.stringify({
      hospitalId, note, tests: rows.map(({ name, kept }) => ({ name, keepSlipId: kept?.id })),
    }));
    rows.forEach(({ file }, i) => file && body.set(slipField(i), file));
    try {
      const response = await fetch("/api/requests", { method: "POST", body });
      if (response.ok) {
        router.push("/student?notice=requested");
        router.refresh();
        return; // Stay busy until the next page replaces this form.
      }
      setError((await response.json()).error);
    } catch {
      setError("Could not send the request. Check your connection and reload before trying again.");
    }
    setBusy(false);
  }

  return (
    <Card>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label>
          Hospital
          <select required value={hospitalId} disabled={busy} onChange={(e) => setHospitalId(e.target.value)}>
            <option value="" disabled>Choose a hospital</option>
            {hospitals.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {rows.map((row, i) => (
          <div className="item form" style={{ margin: 0 }} key={row.key} role="group" aria-label={`Test ${i + 1}`}>
            <label>
              Medical test {i + 1}
              <input
                required
                maxLength={MAX_TEST_NAME}
                autoComplete="off"
                value={row.name}
                disabled={busy}
                onChange={(e) => change(row.key, { name: e.target.value })}
              />
            </label>
            {row.kept ? (
              <div>
                <b style={{ fontSize: 15 }}>Doctor&apos;s slip</b>
                <p className="soft" style={{ overflowWrap: "anywhere" }}>{row.kept.name}</p>
              </div>
            ) : (
              <label>
                Doctor&apos;s slip (optional)
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  disabled={busy}
                  onChange={(e) => change(row.key, { file: e.target.files?.[0] ?? null })}
                />
              </label>
            )}
            {(row.kept || rows.length > 1) && (
              <div className="wide row">
                {row.kept && (
                  <Button type="button" disabled={busy} onClick={() => change(row.key, { kept: null })}>
                    Change slip
                  </Button>
                )}
                {rows.length > 1 && (
                  <Button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove test ${i + 1}`}
                    onClick={() => setRows((all) => all.filter(({ key }) => key !== row.key))}
                  >
                    Remove
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
        <div>
          <Button type="button" disabled={busy || rows.length >= MAX_TESTS} onClick={add}>Add another test</Button>
        </div>
        {again && (
          <label>
            Your reply (optional)
            <textarea
              rows={3}
              maxLength={MAX_COMMENT}
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        )}
        <p className="soft">
          Your TU letter is attached for you. Slips can be PDF, JPG or PNG, up to 10 MB each. You cannot change
          the request after sending it.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <div>
          <Button primary disabled={busy}>Send to hospital</Button>
        </div>
      </form>
    </Card>
  );
}
