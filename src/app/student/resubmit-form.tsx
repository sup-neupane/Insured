"use client";

import { useActionState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { MAX_COMMENT } from "@/lib/review";
import { submitAgain } from "./submit/actions";

export function ResubmitForm({ office }: { office: string }) {
  const [error, action, pending] = useActionState(submitAgain, "");
  return (
    <Card>
      <form action={action} className="stack">
        <h3>Submit again to {office}</h3>
        <p className="soft">{office} gets the same approved papers with your reply. You do not need to upload anything.</p>
        <label>
          Your reply
          <textarea name="note" rows={3} maxLength={MAX_COMMENT} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div>
          <Button primary disabled={pending}>Submit again</Button>
        </div>
      </form>
    </Card>
  );
}
