"use client";

import type { PDFPageProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";

export function usePdfPages(bytes: Uint8Array | null) {
  const [result, setResult] = useState<{ pages: PDFPageProxy[]; error?: string }>({ pages: [] });

  useEffect(() => {
    if (!bytes) return;
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url,
      ).toString();
      if (cancelled) return;
      const task = pdfjs.getDocument({ data: bytes.slice() });
      destroy = () => task.destroy();
      const pdf = await task.promise;
      const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
      if (!cancelled) setResult({ pages });
    })().catch(() => !cancelled && setResult({ pages: [], error: "Could not open the PDF." }));
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [bytes]);

  return result;
}

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function PageCanvas({ page, scale }: { page: PDFPageProxy; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || scale <= 0) return;
    const viewport = page.getViewport({ scale: scale * Math.min(window.devicePixelRatio, 2) });
    // Drawn aside first, so the old picture stays until the new one is ready.
    const next = document.createElement("canvas");
    next.width = viewport.width;
    next.height = viewport.height;
    const task = page.render({ canvas: next, viewport });
    task.promise.then(() => {
      canvas.width = next.width;
      canvas.height = next.height;
      canvas.getContext("2d")!.drawImage(next, 0, 0);
    }).catch(() => {}); // cancelled by the next zoom
    return () => task.cancel();
  }, [page, scale]);
  const size = page.getViewport({ scale });
  return <canvas ref={ref} style={{ display: "block", width: size.width, height: size.height }} />;
}