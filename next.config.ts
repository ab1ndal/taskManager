import type { NextConfig } from "next";

// No script-src: inline scripts from Next.js would need a nonce on every response, which this does not add.
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera reads receipts and the microphone takes grocery dictation; nothing uses location.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: SECURITY_HEADERS }];
  },
  typescript: {
    // Type checking runs as `npm run typecheck` (TypeScript 7 via tsgo) ahead of `next build`
    // in the `build` script, so the in-process checker would only duplicate it — on the older
    // TypeScript 6 API at that, since the `typescript` package here is the 6.0 compatibility
    // shim that typescript-eslint and ts-jest need. `experimental.useTypeScriptCli` is not an
    // option: it looks for `typescript/bin/tsc`, which the shim does not ship.
    ignoreBuildErrors: true,
  },
  experimental: {
    serverActions: {
      // Grocery dictation uploads its recording to a server action (transcribe-actions.ts). The
      // default 1 MB would reject a long list; transcribe-schema.ts caps the audio at 2 MB, and
      // the extra room covers multipart overhead. Stays under Vercel's 4.5 MB request limit.
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
