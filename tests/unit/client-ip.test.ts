import { expect, test } from "bun:test";
import { clientIp } from "@/server/auth/client-ip";

test("ignores the header when no proxy is trusted", () => {
  expect(clientIp("1.1.1.1", 0)).toBeNull();
  expect(clientIp("1.1.1.1", Number.NaN)).toBeNull();
  expect(clientIp(null, 1)).toBeNull();
});

test("takes the address the outermost trusted proxy saw, not what the client claimed", () => {
  expect(clientIp("forged, 2.2.2.2", 1)).toBe("2.2.2.2");
  expect(clientIp("forged, 2.2.2.2, 10.0.0.1", 2)).toBe("2.2.2.2");
  expect(clientIp("2.2.2.2", 2)).toBeNull();
});
