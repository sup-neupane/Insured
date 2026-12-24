"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePage } from "@/server/authorization";
import { StudentError, submitApplication } from "@/server/student/service";

const schema = z.object({ letter: z.uuid(), idCard: z.uuid() });

export async function submit(_: string, form: FormData): Promise<string> {
  const viewer = await requirePage("/student");
  const ids = schema.safeParse(Object.fromEntries(form));
  if (!ids.success) return "Upload both files first.";
  try {
    await submitApplication(viewer, ids.data);
  } catch (error) {
    if (error instanceof StudentError) return error.message;
    throw error;
  }
  redirect("/student");
}