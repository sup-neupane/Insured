"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePage } from "@/server/authorization";
import { MAX_COMMENT } from "@/lib/review";
import { resubmit, StudentError, submitApplication } from "@/server/student/service";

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

const noteSchema = z.string().trim().min(1).max(MAX_COMMENT);

/** Sends an application again after Academic Wing or Campus Chief rejected it. */
export async function submitAgain(_: string, form: FormData): Promise<string> {
  const viewer = await requirePage("/student");
  const note = noteSchema.safeParse(form.get("note"));
  if (!note.success) return "Write a short reply to the office.";
  try {
    await resubmit(viewer, note.data);
  } catch (error) {
    if (error instanceof StudentError) return error.message;
    throw error;
  }
  redirect("/student?notice=resubmitted");
}
