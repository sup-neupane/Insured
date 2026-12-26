"use client";

import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { FilePreview } from "@/components/file-preview";
import { useDrag, ZoomButtons } from "@/components/letter/canvas-tools";
import { PageCanvas, usePdfPages, useWidth } from "@/components/letter/pdf";
import type { StampPlacement } from "@/lib/letter";
import {
  defaultStamp, fitStamp, pngSize, resizeStamp, StampError, stampPdf, toPdf, type Size, type StampCorner,
} from "@/lib/pdf/stamp";

export type StampSource = { id: string; name: string; mimeType: string };
type Loaded = { source: Uint8Array; pdf: Uint8Array; stamp: Uint8Array; stampUrl: string; ratio: number };

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};
/** Room around the page, so that a handle at its edge is not cut off. */
const GUTTER = 18;

async function load(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error((await response.json()).error);
  return new Uint8Array(await response.arrayBuffer());
}

type Props = {
  source: StampSource;
  corner: StampCorner;
  busy: boolean;
  /** Shown above the buttons: the comment field and the error of the last attempt. */
  children: ReactNode;
  onConfirm: (placement: StampPlacement) => void;
  onCancel: () => void;
};

/** Places the stamp on the document. Nothing is saved before `onConfirm`. */
export function StampPlacer({ source, corner, busy, children, onConfirm, onCancel }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  /** null is the default position, which depends on the size of the first page. */
  const [placed, setPlaced] = useState<StampPlacement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [ref, width] = useWidth();
  const { pages, error: pdfError } = usePdfPages(loaded?.pdf ?? null);
  const bind = useDrag<StampPlacement>();

  const { id, mimeType } = source;
  useEffect(() => {
    let cancelled = false;
    let stampUrl: string | undefined;
    (async () => {
      const [bytes, stamp] = await Promise.all([load(`/api/documents/${id}`), load("/api/stamp")]);
      const pdf = await toPdf(bytes, mimeType);
      if (cancelled) return;
      stampUrl = URL.createObjectURL(new Blob([stamp], { type: "image/png" }));
      const size = pngSize(stamp);
      setLoaded({ source: bytes, pdf, stamp, stampUrl, ratio: size.height / size.width });
    })().catch((e: Error) => !cancelled && setError(e.message || "Could not load the letter and the stamp."));
    return () => {
      cancelled = true;
      if (stampUrl) URL.revokeObjectURL(stampUrl);
    };
  }, [id, mimeType]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const sheets: Size[] = pages.map((page) => {
    const view = page.getViewport({ scale: 1 });
    return { width: view.width, height: view.height };
  });
  const ratio = loaded?.ratio ?? 1;
  const placement = placed ?? (sheets[0] ? defaultStamp(corner, sheets[0], ratio) : null);
  const problem = error || pdfError;

  const put = (next: StampPlacement) => setPlaced(fitStamp(next, sheets[next.page]!, ratio));

  function nudge(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!arrow || !placement) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    put({ ...placement, x: placement.x + arrow[0] * step, y: placement.y + arrow[1] * step });
  }

  async function preview() {
    if (!loaded || !placement) return;
    setDrawing(true);
    setError("");
    try {
      const bytes = await stampPdf(loaded.source, mimeType, loaded.stamp, placement);
      setPreviewUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" })));
    } catch (e) {
      setError(e instanceof StampError ? e.message : "Could not create the preview.");
    }
    setDrawing(false);
  }

  return (
    <div className="stack">
      <h3>{previewUrl ? "Check the stamped letter" : "Place the stamp"}</h3>
      {!previewUrl && (
        <>
          <p className="soft" id="stamp-help">
            Drag the stamp to move it and its corner to resize it. Arrow keys move it by 1 point, with Shift by 10.
          </p>
          <div className="row">
            <ZoomButtons zoom={zoom} onChange={setZoom} />
            <Button type="button" disabled={busy || !placed} onClick={() => setPlaced(null)}>Reset position</Button>
          </div>
        </>
      )}
      {/* Always mounted, because useWidth measures this element. */}
      <div ref={ref}>
        {previewUrl ? (
          <FilePreview key={previewUrl} url={previewUrl} mimeType="application/pdf" name="Stamped letter" tall />
        ) : !placement ? (
          !problem && <p className="soft" role="status">Loading the letter and the stamp</p>
        ) : pages.map((page, index) => {
          const sheet = sheets[index]!;
          const scale = (Math.max(0, width - 2 * GUTTER - 3) / sheet.width) * zoom;
          const move = bind(placement, scale, (start, dx, dy) => put({ ...start, x: start.x + dx, y: start.y + dy }));
          return (
            <section key={index} style={{ marginBottom: 20 }} aria-label={`Page ${index + 1}`}>
              {pages.length > 1 && (
                <div className="row sp" style={{ marginBottom: 8 }}>
                  <b>Page {index + 1}</b>
                  {placement.page !== index && (
                    <Button type="button" disabled={busy} onClick={() => put({ ...placement, page: index })}>
                      Move stamp here
                    </Button>
                  )}
                </div>
              )}
              <div className="scroller" style={{ padding: GUTTER }}>
                <div className="sheet" style={{ width: sheet.width * scale, height: sheet.height * scale }}>
                  <PageCanvas page={page} scale={scale} />
                  {placement.page === index && (
                    <div
                      className="stamp"
                      style={{
                        left: placement.x * scale, top: placement.y * scale,
                        width: placement.w * scale, height: placement.w * ratio * scale,
                      }}
                    >
                      <div
                        role="button" tabIndex={0} aria-label="Stamp" aria-describedby="stamp-help"
                        aria-disabled={busy} onKeyDown={busy ? undefined : nudge}
                        {...(!busy && move)}
                        onPointerDown={busy ? undefined : (event: PointerEvent<HTMLElement>) => {
                          // Dragging suppresses the usual focus, which the arrow keys need.
                          event.currentTarget.focus({ preventScroll: true });
                          move.onPointerDown(event);
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={loaded!.stampUrl} alt="" draggable={false} />
                      </div>
                      {!busy && (
                        <span
                          className="grip size" aria-label="Resize stamp"
                          {...bind(placement, scale, (start, dx, dy) =>
                            setPlaced(resizeStamp(start, dx, dy, sheet, ratio)))}
                        >
                          ⤡
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
      {children}
      {problem && <p className="error" role="alert">{problem} You can cancel and upload a scan instead.</p>}
      <p className="soft">You can change the position only before you confirm. After that the letter is sent.</p>
      <div className="row">
        <Button type="button" primary disabled={busy || drawing || !placement} onClick={() => placement && onConfirm(placement)}>
          Confirm and send
        </Button>
        {previewUrl ? (
          <Button type="button" disabled={busy} onClick={() => setPreviewUrl(null)}>Back to edit</Button>
        ) : (
          <Button type="button" disabled={busy || drawing || !placement} onClick={preview}>Preview final</Button>
        )}
        <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
