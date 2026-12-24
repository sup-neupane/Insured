import Link from "next/link";
import type { ComponentProps } from "react";

type Variant = { primary?: boolean };

const classes = (base: string, primary: boolean | undefined, extra: string | undefined) =>
  [base, primary && "pri", extra].filter(Boolean).join(" ") || undefined;

export function Button({ primary, className, ...props }: ComponentProps<"button"> & Variant) {
  return <button className={classes("", primary, className)} {...props} />;
}

export function ButtonLink({ primary, className, ...props }: ComponentProps<typeof Link> & Variant) {
  return <Link className={classes("btn", primary, className)} {...props} />;
}
