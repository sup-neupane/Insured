"use client";

import { useRef, type PointerEvent } from "react";
import { MAX_STROKE_POINTS, MAX_STROKES } from "@/lib/letter";
import { PAD, strokePath, type Point, type Stroke } from "@/lib/letter-layout";

const MIN_DISTANCE = 3;

type Props = {
  strokes: Stroke[];
  onChange: (change: (strokes: Stroke[]) => Stroke[]) => void;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
};

/** Sign with a finger, a pen or the mouse. */
export function SignaturePad({ strokes, onChange, disabled, invalid, describedBy }: Props) {
  const drawing = useRef<number | null>(null);

  function pointAt(event: PointerEvent<SVGSVGElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (value: number, max: number) => Math.round(Math.min(Math.max(value, 0), 1) * max * 10) / 10;
    return [at((event.clientX - box.left) / box.width, PAD.width), at((event.clientY - box.top) / box.height, PAD.height)];
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (disabled || drawing.current !== null || event.button !== 0 || strokes.length >= MAX_STROKES) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = event.pointerId;
    const point = pointAt(event);
    onChange((all) => [...all, [point]]);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (drawing.current !== event.pointerId) return;
    const point = pointAt(event);
    onChange((all) => {
      const stroke = all.at(-1);
      const last = stroke?.at(-1);
      if (!stroke || !last || stroke.length >= MAX_STROKE_POINTS) return all;
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_DISTANCE) return all;
      return [...all.slice(0, -1), [...stroke, point]];
    });
  }

  function end(event: PointerEvent<SVGSVGElement>) {
    if (drawing.current === event.pointerId) drawing.current = null;
  }

  return (
    <svg
      className={invalid ? "pad bad" : "pad"}
      role="img"
      aria-label="Signature"
      aria-describedby={describedBy}
      viewBox={`0 0 ${PAD.width} ${PAD.height}`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {strokes.map((stroke, i) => (
        <path key={i} d={strokePath(stroke)} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
