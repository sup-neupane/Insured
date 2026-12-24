"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePage } from "@/server/authorization";
import { MAX_COMMENT } from "@/lib/review";
import { resubmit, StudentError, submitApplication, submitToTu } from "@/server/student/service";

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

/** Takes nothing from the browser: the server picks the signed letter. */
export async function sendToTu(): Promise<string> {
  const viewer = await requirePage("/student");
  try {
    await submitToTu(viewer);
  } catch (error) {
    if (error instanceof StudentError) return error.message;
    throw error;
  }
  redirect("/student?notice=sent-to-tu");
}

/** Sends the same papers again after Academic Wing, Campus Chief or TU refused them. */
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
