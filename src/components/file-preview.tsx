"use client";

import { useEffect, useState } from "react";
import { PageCanvas, usePdfPages, useWidth } from "./letter/pdf";

type Props = { url: string; mimeType: string; name: string; tall?: boolean };

/** Shows a PDF or an image. Give it a `key` that changes with the file. */
export function FilePreview({ url, mimeType, name, tall }: Props) {
  const isPdf = mimeType === "application/pdf";
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [failed, setFailed] = useState(false);
  const [ref, width] = useWidth();
  const { pages, error } = usePdfPages(bytes);

  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const loaded = new Uint8Array(await response.arrayBuffer());
        if (!cancelled) setBytes(loaded);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [url, isPdf]);

  return (
    <div ref={ref} className="letter preview" style={tall ? { maxHeight: "75vh" } : undefined}>
      {isPdf ? (
        (failed ? "Could not load the file." : error) ?? (pages.length === 0 ? <p className="soft">Loading file</p> : pages.map((page, i) => (
          <PageCanvas key={i} page={page} scale={Math.max(0, width) / page.getViewport({ scale: 1 }).width} />
        )))
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} style={{ maxWidth: "100%" }} />
      )}
    </div>
  );
}
