"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./logo";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/student", label: "Student" },
  { href: "/admin", label: "Admin" },
  { href: "/hospital", label: "Hospital" },
];

export function Header() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

  return (
    <header>
      <div className="wrap">
        <Link className="logo" href="/">
          <Logo />
        </Link>
        <nav aria-label="Portals">
          {LINKS.map(({ href, label }) => (
            // No prefetch: the portals answer with redirects and 403s that depend on the session.
            <Link
              key={href}
              href={href}
              prefetch={href === "/" ? undefined : false}
              className={isActive(href) ? "on" : undefined}
              aria-current={isActive(href) ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
