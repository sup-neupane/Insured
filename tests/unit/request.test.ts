import { expect, test } from "bun:test";
import { MAX_TESTS, MAX_TEST_NAME, requestSchema } from "@/lib/request";

const hospitalId = "0b8f2a52-7c0f-4b52-9f0e-2f7a7a3c1d11";
const valid = (over: object) => requestSchema.safeParse({ hospitalId, note: "", tests: [{ name: "X-ray" }], ...over });

test("a request needs a hospital and one to twenty named tests", () => {
  expect(valid({}).success).toBe(true);
  expect(valid({ hospitalId: "" }).success).toBe(false);
  expect(valid({ tests: [] }).success).toBe(false);
  expect(valid({ tests: Array(MAX_TESTS).fill({ name: "X" }) }).success).toBe(true);
  expect(valid({ tests: Array(MAX_TESTS + 1).fill({ name: "X" }) }).success).toBe(false);
  expect(valid({ tests: [{ name: "   " }] }).success).toBe(false);
  expect(valid({ tests: [{ name: "x".repeat(MAX_TEST_NAME + 1) }] }).success).toBe(false);
  expect(valid({ tests: [{ name: "X-ray", keepSlipId: "nonsense" }] }).success).toBe(false);
});

test("names are trimmed", () => {
  expect(valid({ tests: [{ name: "  रगत जाँच " }] }).data!.tests[0]!.name).toBe("रगत जाँच");
});
