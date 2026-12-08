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
  // Build uji PWA berdampingan dengan dev server (mis. NEXT_DIST_DIR=.next-pwa) tanpa berbagi folder .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  // Metadata (link manifest, meta apple-*) harus tertulis di <head> sejak awal. Secara bawaan Next mengalirkannya di <body>
  // untuk browser biasa, dan Chrome hanya membaca <link rel="manifest"> di <head>: akibatnya tombol pasang tidak pernah muncul.
  htmlLimitedBots: /.*/,
  // Pindah menu bolak-balik dalam 30 detik memakai halaman yang sudah dimuat (tanpa baca ulang Sheet);
  // prefetch penuh (menu, tab) juga paling lama 30 detik, jadi tidak menampilkan data lebih tua dari itu.
  // Aksi tulis memanggil revalidatePath, yang mengosongkan cache ini.
  experimental: { staleTimes: { dynamic: 30, static: 30 } },
  async headers() {
    return [
      // Service worker tidak boleh di-cache browser/CDN supaya pembaruan langsung dipakai; cakupan seluruh situs.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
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
  // Pustaka ekspor Word/PowerPoint/Excel dimuat apa adanya di server, tidak dibundel.
  serverExternalPackages: ["docx", "pptxgenjs", "exceljs"],
  // Gambar template (logo, latar sampul) dibaca lewat fs oleh route ekspor Rekap.
  outputFileTracingIncludes: {
    "/rekap/word": ["./src/export/assets/**"],
    "/rekap/pdf": ["./src/export/assets/**"],
    "/rekap/pptx": ["./src/export/assets/**"],
    "/rekap/excel": ["./src/export/assets/**"],
    "/riwayat/excel": ["./src/export/assets/**"],
  },
};

export default nextConfig;
