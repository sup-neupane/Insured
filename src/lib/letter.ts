import { z } from "zod";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 10;
export const FONT_SIZES = [8, 10, 11, 12, 14, 16, 18, 22, 28, 36];
export const LINE_HEIGHT = 1.35;
export const FONT_STACK = "Figtree, Deva, sans-serif";
export const UPLOAD_KINDS = ["FSU_LETTER", "STUDENT_ID"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** x, y, w, h and size are PDF points on the page as displayed, from its top-left. */
export const textBoxSchema = z.object({
  id: z.string().min(1).max(64),
  page: z.number().int().min(0).max(MAX_PAGES - 1),
  x: z.number().min(0).max(5000),
  y: z.number().min(0).max(5000),
  w: z.number().min(10).max(5000),
  h: z.number().min(8).max(5000),
  size: z.number().min(8).max(48),
  text: z.string().max(1000),
});
export const boxesSchema = z.array(textBoxSchema).max(100);
export type TextBox = z.infer<typeof textBoxSchema>;

/** Same units and origin as a text box. The height follows the stamp image. A PDF page has at most 14400 points. */
export const stampPlacementSchema = z.object({
  page: z.number().int().min(0).max(MAX_PAGES - 1),
  x: z.number().min(0).max(14_400),
  y: z.number().min(0).max(14_400),
  w: z.number().min(1).max(14_400),
});
export type StampPlacement = z.infer<typeof stampPlacementSchema>;
