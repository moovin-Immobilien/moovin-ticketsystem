import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Alle Seiten sind nutzer- und datenabhängig (Login, Live-Daten) → bewusst ohne Cache Components.
  cacheComponents: false,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Alte Adressen aus der Zeit vor „Einstellungen“ – Lesezeichen funktionieren weiter
  async redirects() {
    return [
      { source: "/objekte", destination: "/einstellungen", permanent: false },
      { source: "/autonomie", destination: "/einstellungen/autonomie", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
