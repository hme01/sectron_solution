import type { NextConfig } from "next";

/**
 * Sicherheits-Header für alle Antworten. Die Content-Security-Policy erlaubt
 * nur eigene Ressourcen; Inline-Styles werden von Next.js/Radix benötigt.
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // pdfkit und pdfjs laden Schriftdaten zur Laufzeit aus node_modules.
  serverExternalPackages: ["pdfkit", "pdfjs-dist", "@node-rs/argon2", "pg"],
  experimental: {
    // Datenimport: Dateien bis 10 MB (zuzüglich Formular-Overhead)
    proxyClientMaxBodySize: "12mb",
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
