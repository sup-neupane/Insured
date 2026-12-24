/**
 * The client address as seen by the outermost trusted proxy, or null when it cannot be
 * trusted. Each proxy appends the address it saw, so only the last `hops` entries are real.
 */
export function clientIp(forwardedFor: string | null, hops: number): string | null {
  if (!forwardedFor || !Number.isInteger(hops) || hops < 1) return null;
  const addresses = forwardedFor.split(",").map((part) => part.trim());
  return addresses[addresses.length - hops] || null;
}
