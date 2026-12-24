import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { SubNav } from "@/components/sub-nav";

export default function NotFound() {
  return (
    <>
      <SubNav title="Page not found" />
      <Card>
        <p style={{ marginBottom: 16 }}>There is no page at this address.</p>
        <ButtonLink primary href="/">
          Go home
        </ButtonLink>
      </Card>
    </>
  );
}
