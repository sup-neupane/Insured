"use client";

import { useState, type PointerEvent } from "react";
import { Button } from "@/components/button";

/** Shared by the letter editor and the stamp placer. */

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Pointer dragging for things on a page. `bind` gives the handlers of one handle; `onMove`
 * gets what `item` was when the drag started and the distance since then in points.
 */
export function useDrag<T>() {
  const [drag, setDrag] = useState<{ px: number; py: number; start: T } | null>(null);
  const end = () => setDrag(null);
  return (item: T, scale: number, onMove: (start: T, dx: number, dy: number) => void) => ({
    onPointerDown(event: PointerEvent) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ px: event.clientX, py: event.clientY, start: item });
    },
    onPointerMove(event: PointerEvent) {
      if (drag) onMove(drag.start, (event.clientX - drag.px) / scale, (event.clientY - drag.py) / scale);
    },
    onPointerUp: end,
    onPointerCancel: end,
  });
}

export function ZoomButtons({ zoom, onChange }: { zoom: number; onChange: (zoom: number) => void }) {
  return (
    <>
      <Button type="button" aria-label="Zoom out" disabled={zoom <= 0.75} onClick={() => onChange(zoom - 0.25)}>−</Button>
      <Button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => onChange(zoom + 0.25)}>+</Button>
    </>
  );
}
