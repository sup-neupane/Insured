/**
 * Where everything on the FSU letter is, in points from the top left of an A4 page. Measured on
 * docs/reference/fsu_letter_scan.pdf. The template script and the browser both use it.
 */

const LINE_PITCH = 20.4;

export const LETTER = {
  page: { width: 595.28, height: 841.89 },
  left: 72,
  right: 523.28,
  size: 13.5,
  color: "#11140f",
  /** Every `y` is the middle of a line. */
  date: { y: 80, labelX: 408, x: 446 },
  linePitch: LINE_PITCH,
  closingY: 692.6,
  signature: { x: 405, y: 680, w: 75, h: 40, dotsY: 718 },
  name: { y: 734, dotsX: 441, dotsY: 738 },
} as const;

/** The middle of a line of the letter, counted from the first line of the address. */
export const bodyLine = (index: number) => 144 + index * LINE_PITCH;

/** Lines above the reason. */
export const OPENING_LINES = 9;
export const MAX_REASON_LINES = 3;

/** Breaks text into lines of at most `max`. A word wider than a line breaks between graphemes, never inside one. */
export function wrap(text: string, max: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer) <= max) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const { segment } of new Intl.Segmenter("ne").segment(word)) {
      if (line && measure(line + segment) > max) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

