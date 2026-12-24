import { z } from "zod";
import { MAX_COMMENT } from "./review";

export const MAX_TESTS = 20;
export const MAX_TEST_NAME = 200;
/** All slips of one request together. Each one also has the usual limit for a file. */
export const MAX_REQUEST_BYTES = 30 * 1024 * 1024;

/** The form field that carries a new slip for the test at `index`. */
export const slipField = (index: number) => `slip-${index}`;

/** What the student fills in. New slips travel beside it, in `slipField`. */
export const requestSchema = z.object({
  hospitalId: z.uuid(),
  note: z.string().trim().max(MAX_COMMENT),
  tests: z.array(z.object({
    name: z.string().trim().min(1).max(MAX_TEST_NAME),
    /** A slip already sent with an earlier request of this application. */
    keepSlipId: z.uuid().optional(),
  })).min(1).max(MAX_TESTS),
});
