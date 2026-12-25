import { asc } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "./db";
import { insuranceHospitals, insuranceItems } from "./db/schema";

const line = z.string().trim().min(1).max(300);
const item = z.strictObject({ title: line, details: z.string().trim().max(2000).optional() });

/** The shape of `data/insurance.json`. Unknown keys are refused, so a typo is not dropped silently. */
export const insuranceSchema = z.strictObject({
  covered: z.array(item),
  notCovered: z.array(item),
  discounts: z.array(item),
  hospitals: z.array(z.strictObject({
    name: line,
    address: line,
    phones: z.array(z.string().trim().regex(/^\+?[0-9][0-9 ()-]{4,24}$/, "not a phone number")).min(1).max(5),
    email: z.email().optional(),
  })),
}).refine(
  ({ hospitals }) => new Set(hospitals.map(({ name }) => name)).size === hospitals.length,
  { message: "Two hospitals have the same name.", path: ["hospitals"] },
);

const LISTS = [["covered", "COVERED"], ["notCovered", "NOT_COVERED"], ["discounts", "DISCOUNT"]] as const;

/** Replaces all insurance information with the file's content, or changes nothing. */
export async function seedInsurance(input: unknown) {
  const data = insuranceSchema.parse(input);
  const items = LISTS.flatMap(([key, category]) =>
    data[key].map((entry, position) => ({ ...entry, category, position })));
  await getDb().transaction(async (tx) => {
    await tx.delete(insuranceItems);
    await tx.delete(insuranceHospitals);
    if (items.length) await tx.insert(insuranceItems).values(items);
    if (data.hospitals.length) await tx.insert(insuranceHospitals).values(data.hospitals);
  });
  return { items: items.length, hospitals: data.hospitals.length };
}

export async function getInsurance() {
  const [items, hospitals] = await Promise.all([
    getDb().select().from(insuranceItems).orderBy(asc(insuranceItems.position)),
    getDb().select().from(insuranceHospitals).orderBy(asc(insuranceHospitals.name)),
  ]);
  return {
    covered: items.filter(({ category }) => category === "COVERED"),
    notCovered: items.filter(({ category }) => category === "NOT_COVERED"),
    discounts: items.filter(({ category }) => category === "DISCOUNT"),
    hospitals,
  };
}