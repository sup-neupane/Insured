"use client";

import { useActionState } from "react";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { submitNewPassword } from "./actions";

export function ChangePasswordForm({ minLength }: { minLength: number }) {
  const [state, action, pending] = useActionState(submitNewPassword, {});
  const errorFor = (field: string) => (state.field === field ? state.message : undefined);
  return (
    <form action={action} className="card stack">
      <Field
        label="Current password"
        name="current"
        type="password"
        autoComplete="current-password"
        maxLength={128}
        error={errorFor("current")}
        required
      />
      <Field
        label={`New password (at least ${minLength} characters)`}
        name="next"
        type="password"
        autoComplete="new-password"
        minLength={minLength}
        maxLength={128}
        error={errorFor("next")}
        required
      />
      <Field
        label="New password again"
        name="confirm"
        type="password"
        autoComplete="new-password"
        maxLength={128}
        error={errorFor("confirm")}
        required
      />
      <Button primary disabled={pending}>
        {pending ? "Saving" : "Save password"}
      </Button>
    </form>
  );
}
