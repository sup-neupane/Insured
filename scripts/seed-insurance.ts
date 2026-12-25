import { readFile } from "node:fs/promises";
import { z } from "zod";
import { seedInsurance } from "../src/server/insurance";
import { describeError } from "../src/server/log";

const file = process.argv[2] ?? "data/insurance.json";

try {
  const { items, hospitals } = await seedInsurance(JSON.parse(await readFile(file, "utf8")));
  console.log(`Loaded ${items} insurance entries and ${hospitals} hospitals from ${file}.`);
  process.exit(0);
} catch (error) {
  console.error("Nothing was changed.");
  console.error(error instanceof z.ZodError ? z.prettifyError(error) : describeError(error));
  process.exit(1);
}