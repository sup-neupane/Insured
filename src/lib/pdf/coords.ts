export type Rect = { x: number; y: number; w: number; h: number };
export type PageBox = { x: number; y: number; width: number; height: number };

/**
 * Maps a rect on the displayed page (top-left origin, points) to pdf-lib drawImage
 * options, given the unrotated crop box and the page's /Rotate.
 */
export function toPdfPlacement(rect: Rect, crop: PageBox, rotation: number) {
  const r = ((rotation % 360) + 360) % 360;
  const u = rect.x;
  const v = rect.y + rect.h; // the image anchor is its bottom-left corner
  const at =
    r === 90 ? { x: crop.x + v, y: crop.y + u }
    : r === 180 ? { x: crop.x + crop.width - u, y: crop.y + v }
    : r === 270 ? { x: crop.x + crop.width - v, y: crop.y + crop.height - u }
    : { x: crop.x + u, y: crop.y + crop.height - v };
  return { ...at, width: rect.w, height: rect.h, rotate: r };
}