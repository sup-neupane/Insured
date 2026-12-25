import { ButtonLink } from "./button";

/** Previous and Next links; nothing when there is one page. */
export function Pager({ previous, next }: { previous: string | null; next: string | null }) {
  if (!previous && !next) return null;
  return (
    <nav className="row pager" aria-label="Result pages">
      {previous && <ButtonLink href={previous} prefetch={false} scroll={false}>Previous</ButtonLink>}
      {next && <ButtonLink href={next} prefetch={false} scroll={false}>Next</ButtonLink>}
    </nav>
  );
}