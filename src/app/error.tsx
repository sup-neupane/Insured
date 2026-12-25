"use client";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { SubNav } from "@/components/sub-nav";

/** Shown for an unexpected error. It never prints the error's own message. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <>
      <SubNav title="Something went wrong" />
      <Card>
        <p style={{ marginBottom: 16 }}>The page could not be shown. Nothing you already sent is lost.</p>
        <Button primary onClick={retry}>Try again</Button>
      </Card>
    </>
  );
}