import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

const PORTALS: { href: string; title: string; text: string; icon: ReactNode }[] = [
  {
    href: "/student",
    title: "Student portal",
    text: "Write your letter and follow every step.",
    icon: <path d="M15 14h13l6 6v16H15zM20 24h9M20 30h9" />,
  },
  {
    href: "/admin",
    title: "Admin portal",
    text: "Review and sign letters in one queue.",
    icon: <path d="M13 35h22M16 29l14-15 5 5-14 14-6 1z" />,
  },
  {
    href: "/hospital",
    title: "Hospital portal",
    text: "Review test requests and issue approval slips.",
    icon: <path d="M24 14v20M14 24h20" />,
  },
];

// Only what the app itself shows. Add figures here once the office confirms them.
const FACTS = [
  { value: "1 place", text: "for your letters and their status" },
  { value: "5 stages", text: "you can follow online" },
  { value: "3 portals", text: "sharing the same application" },
];

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="logo">
          <Logo />
        </div>
        <h1>Your paperwork, made simple</h1>
      </section>
      <section className="trio" aria-label="Portals">
        {PORTALS.map(({ href, title, text, icon }) => (
          <Link className="card" href={href} key={href} prefetch={false}>
            <svg
              viewBox="0 0 48 48"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path
                d="M41 21c3 11-6 23-19 21C8 40 3 27 9 15 15 4 37 5 41 21z"
                fill="#98b290"
                stroke="none"
              />
              {icon}
            </svg>
            <h3>{title}</h3>
            <p className="soft">{text}</p>
          </Link>
        ))}
      </section>
      <section className="facts" aria-label="Facts">
        {FACTS.map(({ value, text }) => (
          <div key={value}>
            <b>{value}</b>
            <span>{text}</span>
          </div>
        ))}
      </section>
    </>
  );
}
