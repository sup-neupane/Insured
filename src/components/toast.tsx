"use client";

import { useEffect, useState } from "react";
import { Button } from "./button";

const VISIBLE_MS = 6000;

export function Toast({ message }: { message: string }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setOpen(false), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!open) return null;
  return (
    <div className="toast" role="status">
      {message}
      <Button onClick={() => setOpen(false)}>Close</Button>
    </div>
  );
}
