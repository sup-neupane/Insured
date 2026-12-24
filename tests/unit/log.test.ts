import { expect, test } from "bun:test";
import { DrizzleQueryError } from "drizzle-orm";
import { describeError } from "@/server/log";

test("a failed query is logged without its values", () => {
  const cause = Object.assign(new Error('value "Blood sugar" is too long'), {
    code: "23514", constraint_name: "requested_tests_name_length", detail: "Failing row contains (Blood sugar)",
  });
  const text = describeError(new DrizzleQueryError("insert into requested_tests values ($1)", ["Blood sugar"], cause));
  expect(text).not.toContain("Blood sugar");
  expect(text).toContain("23514");
  expect(text).toContain("requested_tests_name_length");
  expect(text).toContain("insert into requested_tests values ($1)");
});

test("other errors keep their stack", () => {
  expect(describeError(new Error("disk full"))).toContain("disk full");
  expect(describeError("odd")).toBe("Unknown error");
});
