import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  AccountImportError,
  createAccounts,
  CSV_COLUMNS,
  type NewAccount,
} from "../src/server/auth/create-accounts";

const USAGE = `Usage: bun run accounts:create <accounts.csv> --out <name>.credentials.csv [--create-hospitals]

CSV columns: ${CSV_COLUMNS.join(",")}
Students need roll_number and campus. Staff need username; campus staff also need campus,
hospital staff need hospital. Leave the other columns empty.

The --out file receives the temporary passwords. It must not exist yet. Hand the passwords
out, then delete it.`;

function toCsv(accounts: NewAccount[]): string {
  const cell = (value: string) => {
    // A leading = + - @ would run as a formula when opened in a spreadsheet.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const lines = accounts.map((a) => [a.role, a.login, a.fullName, a.password].map(cell).join(","));
  return ["role,login,full_name,temporary_password", ...lines, ""].join("\n");
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    "create-hospitals": { type: "boolean", default: false },
  },
});

const [input] = positionals;
const { out } = values;
if (!input || !out) {
  console.error(USAGE);
  process.exit(1);
}
if (!out.endsWith(".credentials.csv")) {
  console.error("--out must end in .credentials.csv, the pattern git ignores.");
  process.exit(1);
}

try {
  const total = await createAccounts(await readFile(input, "utf8"), {
    createHospitals: values["create-hospitals"],
    // "wx" refuses to overwrite an earlier file of passwords.
    deliver: (accounts) => writeFile(out, toCsv(accounts), { flag: "wx", mode: 0o600 }),
  });
  console.log(`Created ${total} accounts. Temporary passwords are in ${out}.`);
  process.exit(0);
} catch (error) {
  if (error instanceof AccountImportError) {
    console.error(`No accounts were created.\n${error.problems.join("\n")}`);
  } else {
    console.error("No accounts were created.", error instanceof Error ? error.message : error);
  }
  process.exit(1);
}
