"use client";

import { useEffect, useState, type PointerEvent } from "react";
import { Button, ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { FONT_SIZES, FONT_STACK, LINE_HEIGHT, type TextBox } from "@/lib/letter";
import { exportPdf } from "./export";
import { PageCanvas, usePdfPages, useWidth } from "./pdf";

type Props = { initial: TextBox[]; initialRevision: number; readOnly: boolean };
type Drag = { id: string; mode: "move" | "size"; px: number; py: number; start: TextBox };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function LetterEditor({ initial, initialRevision, readOnly }: Props) {
  const [template, setTemplate] = useState<Uint8Array | null>(null);
  const [boxes, setBoxes] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [selected, setSelected] = useState<string | null>(null);
  const [size, setSize] = useState(12);
  const [zoom, setZoom] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [ref, width] = useWidth();
  const { pages, error } = usePdfPages(template);

  useEffect(() => {
    fetch("/api/letter-template")
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json()).error);
        setTemplate(new Uint8Array(await response.arrayBuffer()));
      })
      .catch((e: Error) => setMessage(e.message));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(id: string, patch: Partial<TextBox>) {
    setBoxes((all) => all.map((box) => (box.id === id ? { ...box, ...patch } : box)));
    setDirty(true);
    setMessage("");
  }

  function add(page: number) {
    const id = newId();
    const view = pages[page]!.getViewport({ scale: 1 });
    const w = Math.min(220, view.width - 40);
    setBoxes((all) => [...all, { id, page, x: 40, y: 40, w, h: size * LINE_HEIGHT, size, text: "" }]);
    setSelected(id);
    setDirty(true);
  }

  function startDrag(event: PointerEvent, box: TextBox, mode: Drag["mode"]) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(box.id);
    setDrag({ id: box.id, mode, px: event.clientX, py: event.clientY, start: box });
  }

  function move(event: PointerEvent, scale: number, page: { width: number; height: number }) {
    if (!drag) return;
    const dx = (event.clientX - drag.px) / scale;
    const dy = (event.clientY - drag.py) / scale;
    const { start, id } = drag;
    change(id, drag.mode === "move"
      ? { x: clamp(start.x + dx, 0, page.width - start.w), y: clamp(start.y + dy, 0, page.height - start.h) }
      : { w: clamp(start.w + dx, 30, page.width - start.x), h: clamp(start.h + dy, start.size * LINE_HEIGHT, page.height - start.y) });
  }

  async function save() {
    setBusy(true);
    const sent = boxes;
    try {
      const response = await fetch("/api/draft", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ boxes: sent, revision }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setRevision(body.revision);
      setDirty(false);
      setMessage("Draft saved.");
    } catch (e) {
      setMessage((e as Error).message);
    }
    setBusy(false);
  }

  async function download() {
    if (!template) return;
    setBusy(true);
    try {
      const bytes = await exportPdf(template, boxes);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: "fsu_letter_completed.pdf" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("Could not create the PDF.");
    }
    setBusy(false);
  }

  return (
    <div className="stack">
      <Card className="row toolbar">
        {!readOnly && (
          <>
            <label>
              Font size
              <select
                value={boxes.find((b) => b.id === selected)?.size ?? size}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSize(next);
                  if (selected) change(selected, { size: next });
                }}
              >
                {FONT_SIZES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <Button
              disabled={!selected}
              onClick={() => {
                setBoxes((all) => all.filter((b) => b.id !== selected));
                setSelected(null);
                setDirty(true);
              }}
            >
              Delete box
            </Button>
          </>
        )}
        <Button aria-label="Zoom out" disabled={zoom <= 0.75} onClick={() => setZoom(zoom - 0.25)}>−</Button>
        <Button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>+</Button>
        {!readOnly && <Button onClick={save} disabled={busy || !dirty}>Save draft</Button>}
        <Button primary onClick={download} disabled={busy || !template}>Download PDF</Button>
        {!readOnly && <ButtonLink href="/student/submit" onClick={(e) => {
          if (dirty && !confirm("Leave without saving?")) e.preventDefault();
        }}>Next: upload</ButtonLink>}
        <span className="soft" role="status">{message || error}</span>
      </Card>

      <div ref={ref}>
        {pages.map((page, index) => {
          const view = page.getViewport({ scale: 1 });
          const scale = (width / view.width) * zoom;
          return (
            <section key={index} style={{ marginBottom: 20 }}>
              <div className="row sp" style={{ marginBottom: 8 }}>
                <b>Page {index + 1}</b>
                {!readOnly && <Button onClick={() => add(index)}>Add text</Button>}
              </div>
              <div className="scroller">
                <div className="sheet" style={{ width: view.width * scale, height: view.height * scale }}>
                  <PageCanvas page={page} scale={scale} />
                  {boxes.filter((b) => b.page === index).map((box) => (
                    <div
                      key={box.id}
                      className={box.id === selected ? "tbox on" : "tbox"}
                      style={{ left: box.x * scale, top: box.y * scale, width: box.w * scale, height: box.h * scale }}
                    >
                      <textarea
                        aria-label={`Text on page ${index + 1}`}
                        value={box.text}
                        readOnly={readOnly}
                        maxLength={1000}
                        autoFocus={box.id === selected}
                        style={{ fontFamily: FONT_STACK, fontSize: box.size * scale, lineHeight: LINE_HEIGHT }}
                        onFocus={() => setSelected(box.id)}
                        onChange={(e) => change(box.id, {
                          text: e.target.value,
                          h: Math.max(box.h, e.target.scrollHeight / scale),
                        })}
                      />
                      {!readOnly && box.id === selected && (["move", "size"] as const).map((mode) => (
                        <span
                          key={mode}
                          className={`grip ${mode}`}
                          aria-label={mode === "move" ? "Move box" : "Resize box"}
                          onPointerDown={(e) => startDrag(e, box, mode)}
                          onPointerMove={(e) => move(e, scale, view)}
                          onPointerUp={() => setDrag(null)}
                          onPointerCancel={() => setDrag(null)}
                        >
                          {mode === "move" ? "✥" : "⤡"}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}