import path from "node:path";
import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; a nonce-based policy needs middleware.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Evidence files go from the browser straight to Drive's resumable-upload endpoint.
  `connect-src 'self' https://www.googleapis.com${dev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pindah menu bolak-balik dalam 30 detik memakai halaman yang sudah dimuat (tanpa baca ulang Sheet);
  // prefetch penuh (menu, tab) juga paling lama 30 detik, jadi tidak menampilkan data lebih tua dari itu.
  // Aksi tulis memanggil revalidatePath, yang mengosongkan cache ini.
  experimental: { staleTimes: { dynamic: 30, static: 30 } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  outputFileTracingRoot: path.join(import.meta.dirname, "."),
};

export default nextConfig;
