"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./button";

/** A submit button that shows that its form is being sent. */
export function SubmitButton({ pendingLabel, children }: { pendingLabel: string; children: ReactNode }) {
  const { pending } = useFormStatus();
  return <Button disabled={pending}>{pending ? pendingLabel : children}</Button>;
}