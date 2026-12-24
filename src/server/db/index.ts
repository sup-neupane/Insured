import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  return drizzle(postgres(url, { max: 10, onnotice: () => {} }), { schema });
}

type Database = ReturnType<typeof connect>;

// Reuse one pool across hot reloads in development.
const globalForDb = globalThis as unknown as { insuredDb?: Database };

/** Connects on first use, so a production build needs no database. */
export function getDb(): Database {
  return (globalForDb.insuredDb ??= connect());
}
