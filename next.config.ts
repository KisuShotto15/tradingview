import type { NextConfig } from "next";

/**
 * Security headers on every response. The app places real orders through the
 * journal gateway, so it must never be framed by another site (clickjacking:
 * an invisible chart over a decoy button). Nothing embeds it. A full CSP is
 * left out on purpose: the chart talks to many exchange sockets and CDNs, and
 * a wrong list would break live data silently.
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
