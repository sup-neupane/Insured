import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { SubNav } from "@/components/sub-nav";

/** Reads no session: Next.js renders this with every page, which would make them all dynamic. */
export default function Forbidden() {
  return (
    <>
      <SubNav title="403: not your portal" />
      <Card>
        <p style={{ marginBottom: 16 }}>This page belongs to another role.</p>
        {/* /login sends a logged-in user to their own dashboard. */}
        <ButtonLink primary href="/login" prefetch={false}>
          Go to my dashboard
        </ButtonLink>
      </Card>
    </>
  );
}
