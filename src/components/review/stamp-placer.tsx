"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { FilePreview } from "@/components/file-preview";
import { useDrag, ZoomButtons } from "@/components/letter/canvas-tools";
import { SignatureUpload } from "@/components/letter/signature-upload";
import { PageCanvas, usePdfPages, useWidth } from "@/components/letter/pdf";
import type { StampPlacement } from "@/lib/letter";
import {
  defaultSignature, defaultStamp, fitStamp, pngSize, resizeStamp, StampError, stampPdf, toPdf,
  type Signature, type Size, type StampCorner,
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

/** Something that can be moved on the page. */
type Item = {
  name: "Stamp" | "Signature"; src: string; ratio: number; placement: StampPlacement; set: (next: StampPlacement) => void;
};
const pngBytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(",")[1]!), (c) => c.charCodeAt(0));

type Props = {
  source: StampSource;
  corner: StampCorner;
  /** Whether a signature is needed too. */
  signs?: boolean;
  busy: boolean;
  /** Shown above the buttons: the comment field and the error of the last attempt. */
  children: ReactNode;
  onConfirm: (placement: StampPlacement, signature?: Signature) => void;
  onCancel: () => void;
};

/** Places the stamp on the document. Nothing is saved before `onConfirm`. */
export function StampPlacer({ source, corner, signs, busy, children, onConfirm, onCancel }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  /** null is the default position, which depends on the size of the first page. */
  const [placed, setPlaced] = useState<StampPlacement | null>(null);
  /** A PNG data URL, or empty. */
  const [signature, setSignature] = useState("");
  const [signaturePlaced, setSignaturePlaced] = useState<StampPlacement | null>(null);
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

  const signatureImage = useMemo(() => (signature ? pngBytes(signature) : null), [signature]);
  const signatureRatio = signatureImage ? pngSize(signatureImage).height / pngSize(signatureImage).width : 1;
  const signaturePlacement = signaturePlaced ?? (sheets[0] ? defaultSignature(sheets[0], signatureRatio) : null);
  const signed: Signature | undefined = signatureImage && signaturePlacement
    ? { image: signatureImage, placement: signaturePlacement } : undefined;
  const ready = placement && (!signs || signed);

  const items: Item[] = [];
  if (signed) items.push({ name: "Signature", src: signature, ratio: signatureRatio, placement: signed.placement, set: setSignaturePlaced });
  if (loaded && placement) items.push({ name: "Stamp", src: loaded.stampUrl, ratio, placement, set: setPlaced });

  const put = (item: Item, next: StampPlacement) => item.set(fitStamp(next, sheets[next.page]!, item.ratio));

  function nudge(event: KeyboardEvent, item: Item) {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const { placement: at } = item;
    put(item, { ...at, x: at.x + arrow[0] * step, y: at.y + arrow[1] * step });
  }

  async function preview() {
    if (!loaded || !ready) return;
    setDrawing(true);
    setError("");
    try {
      const bytes = await stampPdf(loaded.source, mimeType, loaded.stamp, placement, signed);
      setPreviewUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" })));
    } catch (e) {
      setError(e instanceof StampError ? e.message : "Could not create the preview.");
    }
    setDrawing(false);
  }

  return (
    <div className="stack">
      <h3>{previewUrl ? "Check the stamped letter" : signs ? "Sign and stamp the letter" : "Place the stamp"}</h3>
      {!previewUrl && (
        <>
          <p className="soft" id="stamp-help">
            Drag the {signs ? "signature or the stamp" : "stamp"} to move it and its corner to resize it. Arrow keys move it by 1 point, with Shift by 10.
          </p>
          {signs && (
            <SignatureUpload label="Your signature" value={signature} disabled={busy} onChange={(next) => {
              setSignature(next);
              setSignaturePlaced(null);
            }} />
          )}
          <div className="row">
            <ZoomButtons zoom={zoom} onChange={setZoom} />
            <Button type="button" disabled={busy || !(placed || signaturePlaced)} onClick={() => {
              setPlaced(null);
              setSignaturePlaced(null);
            }}>Reset position</Button>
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
          return (
            <section key={index} style={{ marginBottom: 20 }} aria-label={`Page ${index + 1}`}>
              {pages.length > 1 && (
                <div className="row sp" style={{ marginBottom: 8 }}>
                  <b>Page {index + 1}</b>
                  {items.filter((item) => item.placement.page !== index).map((item) => (
                    <Button key={item.name} type="button" disabled={busy} onClick={() => put(item, { ...item.placement, page: index })}>
                      Move {item.name.toLowerCase()} here
                    </Button>
                  ))}
                </div>
              )}
              <div className="scroller" style={{ padding: GUTTER }}>
                <div className="sheet" style={{ width: sheet.width * scale, height: sheet.height * scale }}>
                  <PageCanvas page={page} scale={scale} />
                  {items.filter((item) => item.placement.page === index).map((item) => {
                    const { name, placement: at } = item;
                    const move = bind(at, scale, (start, dx, dy) => put(item, { ...start, x: start.x + dx, y: start.y + dy }));
                    return (
                      <div
                        key={name} className="stamp"
                        style={{ left: at.x * scale, top: at.y * scale, width: at.w * scale, height: at.w * item.ratio * scale }}
                      >
                        <div
                          role="button" tabIndex={0} aria-label={name} aria-describedby="stamp-help"
                          aria-disabled={busy} onKeyDown={busy ? undefined : (event) => nudge(event, item)}
                          {...(!busy && move)}
                          onPointerDown={busy ? undefined : (event: PointerEvent<HTMLElement>) => {
                            // Dragging suppresses the usual focus, which the arrow keys need.
                            event.currentTarget.focus({ preventScroll: true });
                            move.onPointerDown(event);
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.src} alt="" draggable={false} />
                        </div>
                        {!busy && (
                          <span
                            className="grip size" aria-label={`Resize ${name.toLowerCase()}`}
                            {...bind(at, scale, (start, dx, dy) => item.set(resizeStamp(start, dx, dy, sheet, item.ratio)))}
                          >
                            ⤡
                          </span>
                        )}
                      </div>
                    );
                  })}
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
        <Button type="button" primary disabled={busy || drawing || !ready} onClick={() => ready && onConfirm(placement, signed)}>
          Confirm and send
        </Button>
        {previewUrl ? (
          <Button type="button" disabled={busy} onClick={() => setPreviewUrl(null)}>Back to edit</Button>
        ) : (
          <Button type="button" disabled={busy || drawing || !ready} onClick={preview}>Preview final</Button>
        )}
        <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
