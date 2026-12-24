import { parse } from "csv-parse/sync";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { ROLES } from "../../lib/domain";
import { getDb } from "../db";
import { hospitals, users } from "../db/schema";
import { normalizeRollNumber, normalizeUsername } from "./login";
import { generateTemporaryPassword, hashPassword } from "./password";

const blank = z.literal("", { error: "must be empty for this role" });
const required = (max: number) => z.string().min(1, "is required").max(max, "is too long");
const login = required(64).regex(/^[A-Za-z0-9._/-]+$/, "has characters that are not allowed");

const base = { full_name: required(120) };
const campusStaff = { ...base, username: login, roll_number: blank, campus: required(120), hospital: blank };

const rowSchema = z.discriminatedUnion("role", [
  z.object({
    ...base,
    role: z.literal("STUDENT"),
    roll_number: login,
    username: blank,
    campus: required(120),
    hospital: blank,
  }),
  z.object({ ...campusStaff, role: z.literal("COLLEGE_ADMIN") }),
  z.object({ ...campusStaff, role: z.literal("ACADEMIC_WING") }),
  z.object({ ...campusStaff, role: z.literal("CAMPUS_CHIEF") }),
  z.object({ ...campusStaff, role: z.literal("TU_ADMIN"), campus: z.string() }),
  z.object({ ...campusStaff, role: z.literal("HOSPITAL"), campus: blank, hospital: required(160) }),
]);

export const CSV_COLUMNS = ["role", "roll_number", "username", "full_name", "campus", "hospital"];

export type NewAccount = { role: string; login: string; fullName: string; password: string };

export class AccountImportError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join("\n"));
  }
}

function readRows(csv: string) {
  const records = parse(csv, {
    bom: true,
    columns: true,
    skip_empty_lines: true,
    trim: true,
    info: true,
  }) as unknown as { record: Record<string, string>; info: { lines: number } }[];
  if (records.length === 0) throw new AccountImportError(["The CSV has no accounts."]);

  const missing = CSV_COLUMNS.filter((column) => !(column in records[0]!.record));
  if (missing.length > 0) {
    throw new AccountImportError([`The CSV is missing these columns: ${missing.join(", ")}`]);
  }

  const problems: string[] = [];
  const seen = new Set<string>();
  const rows = records.flatMap(({ record, info }) => {
    const parsed = rowSchema.safeParse(record);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const text = issue.path[0] === "role" ? `must be one of ${ROLES.join(", ")}` : issue.message;
        problems.push(`Line ${info.lines}: ${issue.path.join(".")} ${text}`);
      }
      return [];
    }
    const row = parsed.data;
    const isStudent = row.role === "STUDENT";
    const loginName = isStudent
      ? normalizeRollNumber(row.roll_number)
      : normalizeUsername(row.username);
    const key = `${isStudent}:${loginName}`;
    if (seen.has(key)) problems.push(`Line ${info.lines}: ${loginName} appears twice`);
    seen.add(key);
    return [{ ...row, isStudent, loginName }];
  });
  if (problems.length > 0) throw new AccountImportError(problems);
  return rows;
}

/**
 * Creates every account in the CSV, or none. `deliver` receives the temporary passwords
 * before the transaction commits, so a failed write cannot leave accounts nobody can open.
 */
export async function createAccounts(
  csv: string,
  options: { createHospitals: boolean; deliver: (accounts: NewAccount[]) => Promise<void> },
): Promise<number> {
  const rows = readRows(csv);

  const prepared: ((typeof rows)[number] & { password: string; passwordHash: string })[] = [];
  for (const row of rows) {
    const password = generateTemporaryPassword();
    prepared.push({ ...row, password, passwordHash: await hashPassword(password) });
  }

  await getDb().transaction(async (tx) => {
    const logins = (students: boolean) =>
      rows.filter((row) => row.isStudent === students).map((row) => row.loginName);
    const taken = [
      ...(await tx
        .select({ login: users.rollNumber })
        .from(users)
        .where(inArray(users.rollNumber, logins(true)))),
      ...(await tx
        .select({ login: users.username })
        .from(users)
        .where(inArray(users.username, logins(false)))),
    ];
    if (taken.length > 0) {
      throw new AccountImportError(taken.map(({ login }) => `${login} already has an account`));
    }

    const names = [...new Set(rows.map((row) => row.hospital).filter(Boolean))];
    if (options.createHospitals && names.length > 0) {
      await tx
        .insert(hospitals)
        .values(names.map((name) => ({ name })))
        .onConflictDoNothing();
    }
    const known = await tx
      .select({ id: hospitals.id, name: hospitals.name })
      .from(hospitals)
      .where(inArray(hospitals.name, names));
    const hospitalIds = new Map(known.map(({ id, name }) => [name, id]));
    const unknown = names.filter((name) => !hospitalIds.has(name));
    if (unknown.length > 0) {
      throw new AccountImportError(
        unknown.map((name) => `Unknown hospital "${name}". Use --create-hospitals to add it.`),
      );
    }

    await tx.insert(users).values(
      prepared.map((row) => ({
        role: row.role,
        rollNumber: row.isStudent ? row.loginName : null,
        username: row.isStudent ? null : row.loginName,
        fullName: row.full_name,
        campus: row.campus || null,
        hospitalId: hospitalIds.get(row.hospital) ?? null,
        passwordHash: row.passwordHash,
      })),
    );

    await options.deliver(
      prepared.map((row) => ({
        role: row.role,
        login: row.loginName,
        fullName: row.full_name,
        password: row.password,
      })),
    );
  });
  return rows.length;
}
