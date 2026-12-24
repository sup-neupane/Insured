import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { Header } from "@/components/header";
import { Notice } from "@/components/notice";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Insured", template: "%s | Insured" },
  description: "Student medical insurance paperwork for Pulchowk Campus, in one place.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {["quicksand", "figtree"].map((font) => (
          <link
            key={font}
            rel="preload"
            href={`/fonts/${font}.woff2`}
            as="font"
            type="font/woff2"
            crossOrigin="anonymous"
          />
        ))}
      </head>
      <body>
        <Header />
        {/* Never wrap the page in Suspense: it would turn 403 responses into 200. */}
        <main className="wrap">{children}</main>
        <Suspense>
          <Notice />
        </Suspense>
      </body>
    </html>
  );
}
