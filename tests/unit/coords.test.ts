import { describe, expect, test } from "bun:test";
import { toPdfPlacement } from "@/lib/pdf/coords";

const rect = { x: 30, y: 40, w: 100, h: 20 };
const crop = { x: 10, y: 20, width: 300, height: 500 };

describe("toPdfPlacement", () => {
  for (const [rotation, x, y] of [[0, 40, 460], [90, 70, 50], [180, 280, 80], [270, 250, 490]] as const) {
    test(`rotation ${rotation}`, () => {
      expect(toPdfPlacement(rect, crop, rotation)).toEqual({ x, y, width: 100, height: 20, rotate: rotation });
    });
  }
  test("normalizes negative rotation", () => {
    expect(toPdfPlacement(rect, crop, -90).rotate).toBe(270);
  });
});