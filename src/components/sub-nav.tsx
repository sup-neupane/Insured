import Link from "next/link";
import type { ReactNode } from "react";

export type SubNavLink = { href: string; label: ReactNode; active?: boolean };

/** The sub-heading row: page title on the left, page links and actions on the right. */
export function SubNav({
  title,
  links = [],
  children,
}: {
  title: string;
  links?: SubNavLink[];
  children?: ReactNode;
}) {
  return (
    <div className="sub">
      <h2>{title}</h2>
      {(links.length > 0 || children) && (
        <nav aria-label="Pages">
          {links.map(({ href, label, active }) => (
            <Link
              key={href}
              href={href}
              className={active ? "on" : undefined}
              aria-current={active ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
          {children}
        </nav>
      )}
    </div>
  );
}
