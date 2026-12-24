"use client";

import { useActionState } from "react";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { login } from "./actions";

export function LoginForm({ kind, next }: { kind: "student" | "staff"; next?: string }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action} className="card stack">
      <input type="hidden" name="kind" value={kind} />
      {next && <input type="hidden" name="next" value={next} />}
      <Field
        label={kind === "student" ? "Campus roll number" : "Username"}
        name="identifier"
        autoComplete="username"
        autoCapitalize={kind === "student" ? "characters" : "none"}
        spellCheck={false}
        maxLength={64}
        defaultValue={state.identifier}
        required
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        maxLength={128}
        error={state.error}
        required
      />
      <Button primary disabled={pending}>
        {pending ? "Logging in" : "Log in"}
      </Button>
      <p className="soft">
        {kind === "student"
          ? "Your campus gives you your first password."
          : "Your administrator gives you your username and first password."}
      </p>
    </form>
  );
}
