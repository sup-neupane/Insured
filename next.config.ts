import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Lets the authorization guards answer with a real 403 through forbidden().
  experimental: { authInterrupts: true },
};

export default nextConfig;
