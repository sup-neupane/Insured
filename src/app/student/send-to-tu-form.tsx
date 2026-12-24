"use client";

import { useActionState } from "react";
import { Button } from "@/components/button";
import { sendToTu } from "./submit/actions";

/** One action and no file: the server attaches the signed letter itself. */
export function SendToTuForm() {
  const [error, action, pending] = useActionState(sendToTu, "");
  return (
    <form action={action} className="stack">
      {error && <p className="error" role="alert">{error}</p>}
      <div>
        <Button primary disabled={pending}>Submit to TU</Button>
      </div>
    </form>
  );
}
