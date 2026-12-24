import { DrizzleQueryError } from "drizzle-orm";

/**
 * An error as text for the server log. A failed query carries its values, which may be medical,
 * in its message, its cause and its stack, so only the statement and the error code are kept.
 */
export function describeError(error: unknown): string {
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string; constraint_name?: string } | undefined;
    return ["Query failed", cause?.code, cause?.constraint_name, error.query].filter(Boolean).join(" | ");
  }
  return error instanceof Error ? (error.stack ?? error.message) : "Unknown error";
}
